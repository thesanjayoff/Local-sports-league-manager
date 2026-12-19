"""
Vilaiyattu constraint-based tournament scheduler using Google OR-Tools CP-SAT.
Reads a JSON problem description from stdin and writes a JSON solution to stdout.
Never cancels, postpones, or disqualifies automatically; diagnoses infeasibility
and returns ranked relaxation suggestions for the organiser to approve.
"""

from __future__ import annotations

import json
import sys
import time
from collections import defaultdict
from typing import Any

from ortools.sat.python import cp_model


def hhmm_to_min(value: str) -> int:
    h, m = value.split(":")
    return int(h) * 60 + int(m)


def min_to_hhmm(value: int) -> str:
    h = value // 60
    m = value % 60
    return f"{h:02d}:{m:02d}"


def build_slots(venues: list[dict[str, Any]], match_duration: int, changeover: int, evening_start_min: int) -> list[dict[str, Any]]:
    step = match_duration + changeover
    slots: list[dict[str, Any]] = []
    slot_id = 0
    all_dates = sorted({w["date"] for v in venues for w in v.get("availability", [])})
    date_index = {d: i for i, d in enumerate(all_dates)}
    for v in venues:
        for w in v.get("availability", []):
            start = hhmm_to_min(w["start"])
            end = hhmm_to_min(w["end"])
            cur = start
            while cur + match_duration <= end:
                slots.append({
                    "slotId": slot_id,
                    "venueId": v["id"],
                    "venueName": v.get("courtName") or v.get("name") or v["id"],
                    "date": w["date"],
                    "dayIndex": date_index[w["date"]],
                    "startMin": cur,
                    "endMin": cur + match_duration,
                    "start": min_to_hhmm(cur),
                    "end": min_to_hhmm(cur + match_duration),
                    "isEvening": cur >= evening_start_min,
                    "isLastDay": date_index[w["date"]] == len(all_dates) - 1 if all_dates else False,
                })
                slot_id += 1
                cur += step
    return slots


def overlaps_window(date: str, start_min: int, end_min: int, windows: list[dict[str, Any]]) -> bool:
    for w in windows:
        if w.get("date") != date:
            continue
        ws = hhmm_to_min(w["start"])
        we = hhmm_to_min(w["end"])
        if start_min < we and ws < end_min:
            return True
    return False


def diagnose_infeasibility(
    matches: list[dict[str, Any]],
    teams_by_id: dict[str, dict[str, Any]],
    venues: list[dict[str, Any]],
    slots: list[dict[str, Any]],
    match_duration: int,
    changeover: int,
    min_rest: int,
    max_per_day: int,
    officials: list[dict[str, Any]],
) -> tuple[list[str], list[dict[str, Any]]]:
    reasons: list[str] = []
    relaxations: list[dict[str, Any]] = []
    step = match_duration + changeover
    needed_hours = (len(matches) * step) / 60.0
    available_hours = (len(slots) * step) / 60.0

    if len(slots) < len(matches):
        reasons.append(
            f"Venues provide only {len(slots)} slot(s) ({available_hours:.1f} hours), "
            f"but {len(matches)} match(es) need {needed_hours:.1f} hours."
        )
        # Per-venue detail
        venue_slot_counts = defaultdict(int)
        for s in slots:
            venue_slot_counts[s["venueName"]] += 1
        for v in venues:
            vn = v.get("courtName") or v.get("name") or v["id"]
            vh = (venue_slot_counts[vn] * step) / 60.0
            reasons.append(f"{vn} provides {venue_slot_counts[vn]} slot(s) ({vh:.1f} hours).")
        relaxations.append({
            "action": "add_venue",
            "label": "Add another court or venue",
            "params": {"extraVenues": 1},
            "estimatedImpact": f"Adds ~{max(1, len(slots) // max(1, len(venues)))} slots",
        })
        relaxations.append({
            "action": "extend_day",
            "label": "Extend daily venue hours by 2 hours",
            "params": {"extendMinutes": 120},
            "estimatedImpact": f"Adds ~{max(1, len(venues) * (120 // step))} slots/day",
        })
        relaxations.append({
            "action": "shorten_match",
            "label": "Shorten match duration by 10 minutes",
            "params": {"matchDurationMinutes": max(15, match_duration - 10)},
            "estimatedImpact": "Fits more matches into the same day window",
        })

    # Per-team capacity & blocked window checks
    days = sorted({s["date"] for s in slots})
    team_matches = defaultdict(list)
    for m in matches:
        if m.get("homeTeamId"):
            team_matches[m["homeTeamId"]].append(m)
        if m.get("awayTeamId"):
            team_matches[m["awayTeamId"]].append(m)

    if days:
        max_team_capacity = len(days) * max_per_day
        for tid, tms in team_matches.items():
            t = teams_by_id.get(tid, {"name": tid, "blockedWindows": []})
            if len(tms) > max_team_capacity:
                reasons.append(
                    f"Team '{t.get('name', tid)}' must play {len(tms)} matches, but max {max_per_day}/day "
                    f"over {len(days)} day(s) allows at most {max_team_capacity}."
                )
                relaxations.append({
                    "action": "increase_max_per_day",
                    "label": f"Increase max matches per day from {max_per_day} to {max_per_day + 1}",
                    "params": {"maxMatchesPerDay": max_per_day + 1},
                    "estimatedImpact": f"Raises per-team capacity to {len(days) * (max_per_day + 1)}",
                })
            usable = [
                s for s in slots
                if not overlaps_window(s["date"], s["startMin"], s["endMin"], t.get("blockedWindows") or [])
            ]
            if len(usable) < len(tms):
                reasons.append(
                    f"Team '{t.get('name', tid)}' has only {len(usable)} available slot(s) after blocked windows, "
                    f"but needs {len(tms)} match(es)."
                )
                relaxations.append({
                    "action": "clear_blocked_windows",
                    "label": f"Review blocked dates/times for {t.get('name', tid)}",
                    "params": {"teamId": tid},
                    "estimatedImpact": "Unlocks additional slots for this team",
                })

    if min_rest > 0:
        relaxations.append({
            "action": "reduce_rest",
            "label": f"Reduce minimum rest between matches from {min_rest} min to {max(0, min_rest - 30)} min",
            "params": {"minRestMinutes": max(0, min_rest - 30)},
            "estimatedImpact": "Allows tighter scheduling on fewer days",
        })

    if officials and len(officials) < len(venues):
        reasons.append(
            f"Only {len(officials)} official(s) configured for {len(venues)} concurrent venue(s)."
        )
        relaxations.append({
            "action": "disable_official_constraint",
            "label": "Schedule matches first and assign officials manually",
            "params": {"assignOfficials": False},
            "estimatedImpact": "Removes official concurrency bottleneck",
        })

    if not reasons:
        reasons.append("The combination of rest windows, knockout ordering, blocked dates, and venue/official conflicts left no valid assignment.")

    # Deduplicate relaxations by action
    dedup = []
    seen = set()
    for r in relaxations:
        if r["action"] not in seen:
            seen.add(r["action"])
            dedup.append(r)

    return reasons, dedup


def compute_fairness_report(
    assignments: list[dict[str, Any]],
    matches_by_id: dict[str, dict[str, Any]],
    teams_by_id: dict[str, dict[str, Any]],
    slots: list[dict[str, Any]],
    venues: list[dict[str, Any]],
    evening_start_min: int,
) -> dict[str, Any]:
    team_schedule = defaultdict(list)
    venue_used = defaultdict(int)
    venue_total = defaultdict(int)
    for s in slots:
        venue_total[s["venueId"]] += 1

    day_indices = set()
    for a in assignments:
        venue_used[a["venueId"]] += 1
        m = matches_by_id[a["matchId"]]
        start_abs = a["dayIndex"] * 1440 + hhmm_to_min(a["start"])
        end_abs = a["dayIndex"] * 1440 + hhmm_to_min(a["end"])
        day_indices.add(a["dayIndex"])
        is_late = hhmm_to_min(a["start"]) >= evening_start_min
        if m.get("homeTeamId"):
            team_schedule[m["homeTeamId"]].append((start_abs, end_abs, a["date"], "H", is_late, a["venueId"]))
        if m.get("awayTeamId"):
            team_schedule[m["awayTeamId"]].append((start_abs, end_abs, a["date"], "A", is_late, a["venueId"]))

    team_metrics = []
    total_breaks = 0
    rest_spread_values = []
    late_counts = []
    for tid, events in sorted(team_schedule.items()):
        events.sort(key=lambda x: x[0])
        rests = []
        for i in range(1, len(events)):
            rests.append(max(0, events[i][0] - events[i - 1][1]))
        breaks = sum(1 for i in range(1, len(events)) if events[i][3] == events[i - 1][3])
        total_breaks += breaks
        late = sum(1 for e in events if e[4])
        late_counts.append(late)
        per_day = defaultdict(int)
        for e in events:
            per_day[e[2]] += 1
        min_rest = min(rests) if rests else None
        avg_rest = round(sum(rests) / len(rests), 1) if rests else None
        if avg_rest is not None:
            rest_spread_values.append(avg_rest)
        team_metrics.append({
            "teamId": tid,
            "teamName": teams_by_id.get(tid, {}).get("name", tid),
            "matches": len(events),
            "homeAwayPattern": "".join(e[3] for e in events),
            "breaks": breaks,
            "lateSlots": late,
            "maxMatchesInOneDay": max(per_day.values()) if per_day else 0,
            "minRestMinutes": min_rest,
            "avgRestMinutes": avg_rest,
        })

    n_teams = len(team_schedule)
    theo_min_breaks = (n_teams - 2) if n_teams >= 2 and n_teams % 2 == 0 else 0
    utilization_pct = round((len(assignments) / len(slots)) * 100.0, 1) if slots else 0.0
    span_days = (max(day_indices) - min(day_indices) + 1) if day_indices else 0

    return {
        "totalBreaks": total_breaks,
        "theoreticalMinBreaks": theo_min_breaks,
        "venueUtilizationPct": utilization_pct,
        "tournamentSpanDays": span_days,
        "lateSlotSpread": (max(late_counts) - min(late_counts)) if late_counts else 0,
        "restSpreadMinutes": round((max(rest_spread_values) - min(rest_spread_values)), 1) if len(rest_spread_values) >= 2 else 0.0,
        "venues": [
            {
                "venueId": v["id"],
                "name": v.get("courtName") or v.get("name"),
                "usedSlots": venue_used[v["id"]],
                "availableSlots": venue_total[v["id"]],
                "utilizationPct": round((venue_used[v["id"]] / venue_total[v["id"]]) * 100.0, 1) if venue_total[v["id"]] else 0.0,
            }
            for v in venues
        ],
        "teams": team_metrics,
    }


def solve(payload: dict[str, Any]) -> dict[str, Any]:
    t0 = time.perf_counter()
    matches: list[dict[str, Any]] = payload.get("matches", [])
    teams: list[dict[str, Any]] = payload.get("teams", [])
    venues: list[dict[str, Any]] = payload.get("venues", [])
    officials: list[dict[str, Any]] = payload.get("officials", [])
    shared_player_groups: list[list[str]] = payload.get("sharedPlayerTeamGroups", [])
    previous_assignments: dict[str, dict[str, Any]] = payload.get("previousAssignments", {})

    match_duration = int(payload.get("matchDurationMinutes", 45))
    changeover = int(payload.get("changeoverMinutes", 15))
    min_rest = int(payload.get("minRestMinutes", 60))
    max_per_day = int(payload.get("maxMatchesPerDay", 2))
    evening_start_min = hhmm_to_min(payload.get("eveningStart", "17:00"))
    time_limit_s = float(payload.get("timeLimitSeconds", 8.0))
    move_penalty = int(payload.get("movePenalty", 200))
    assign_officials = bool(payload.get("assignOfficials", bool(officials)))

    teams_by_id = {t["id"]: t for t in teams}
    matches_by_id = {m["id"]: m for m in matches}
    slots = build_slots(venues, match_duration, changeover, evening_start_min)

    if not matches:
        return {
            "feasible": True,
            "status": "OPTIMAL",
            "solveTimeMs": round((time.perf_counter() - t0) * 1000, 2),
            "assignments": [],
            "movedCount": 0,
            "fairness": compute_fairness_report([], matches_by_id, teams_by_id, slots, venues, evening_start_min),
            "diagnosis": [],
            "relaxations": [],
        }

    # Build team conflict sets (same team or shared players across teams)
    team_conflict_pairs: dict[str, set[str]] = defaultdict(set)
    for grp in shared_player_groups:
        for i in range(len(grp)):
            for j in range(len(grp)):
                if i != j:
                    team_conflict_pairs[grp[i]].add(grp[j])

    def match_teams(m: dict[str, Any]) -> set[str]:
        s = set()
        if m.get("homeTeamId"):
            s.add(m["homeTeamId"])
        if m.get("awayTeamId"):
            s.add(m["awayTeamId"])
        return s

    def matches_share_conflict(m1: dict[str, Any], m2: dict[str, Any]) -> bool:
        t1 = match_teams(m1)
        t2 = match_teams(m2)
        if t1 & t2:
            return True
        for a in t1:
            if team_conflict_pairs.get(a, set()) & t2:
                return True
        return False

    # Build valid slots per match (respecting locks and team blocked windows)
    model = cp_model.CpModel()
    x: dict[tuple[int, int], cp_model.IntVar] = {}
    slot_abs_start = [s["dayIndex"] * 1440 + s["startMin"] for s in slots]
    slot_abs_end = [s["dayIndex"] * 1440 + s["endMin"] for s in slots]

    for mi, m in enumerate(matches):
        locked = bool(m.get("isLocked")) and m.get("scheduledDate") and m.get("scheduledStart") and m.get("venueId")
        mt = match_teams(m)
        blocked_windows = []
        for tid in mt:
            blocked_windows.extend(teams_by_id.get(tid, {}).get("blockedWindows") or [])
        candidates = []
        for si, s in enumerate(slots):
            if locked:
                if s["venueId"] == m["venueId"] and s["date"] == m["scheduledDate"] and s["start"] == m["scheduledStart"]:
                    candidates.append(si)
                continue
            if overlaps_window(s["date"], s["startMin"], s["endMin"], blocked_windows):
                continue
            candidates.append(si)
        if not candidates:
            reasons, relaxations = diagnose_infeasibility(
                matches, teams_by_id, venues, slots, match_duration, changeover, min_rest, max_per_day, officials
            )
            return {
                "feasible": False,
                "status": "INFEASIBLE",
                "solveTimeMs": round((time.perf_counter() - t0) * 1000, 2),
                "assignments": [],
                "movedCount": 0,
                "diagnosis": reasons,
                "relaxations": relaxations,
            }
        for si in candidates:
            x[(mi, si)] = model.NewBoolVar(f"x_{mi}_{si}")
        model.Add(sum(x[(mi, si)] for si in candidates) == 1)

    # Hard constraint: no two matches in the same venue slot
    slot_to_matches = defaultdict(list)
    for (mi, si), var in x.items():
        slot_to_matches[si].append(var)
    for si, vars_list in slot_to_matches.items():
        if len(vars_list) > 1:
            model.Add(sum(vars_list) <= 1)

    # Precompute start time and day vars per match for cleaner constraints & objectives
    m_start = []
    m_day = []
    max_abs = max(slot_abs_start) if slot_abs_start else 0
    max_day = max((s["dayIndex"] for s in slots), default=0)
    for mi in range(len(matches)):
        cands = [si for si in range(len(slots)) if (mi, si) in x]
        sv = model.NewIntVar(0, max_abs, f"start_{mi}")
        dv = model.NewIntVar(0, max_day, f"day_{mi}")
        model.Add(sv == sum(slot_abs_start[si] * x[(mi, si)] for si in cands))
        model.Add(dv == sum(slots[si]["dayIndex"] * x[(mi, si)] for si in cands))
        m_start.append(sv)
        m_day.append(dv)

    # Hard constraint: rest window between any two conflicting matches (same team or shared players)
    for i in range(len(matches)):
        for j in range(i + 1, len(matches)):
            if not matches_share_conflict(matches[i], matches[j]):
                continue
            b = model.NewBoolVar(f"ord_{i}_{j}")
            model.Add(m_start[i] + match_duration + min_rest <= m_start[j]).OnlyEnforceIf(b)
            model.Add(m_start[j] + match_duration + min_rest <= m_start[i]).OnlyEnforceIf(b.Not())

    # Hard constraint: max matches per team per day
    days = sorted({s["dayIndex"] for s in slots})
    team_match_indices = defaultdict(list)
    for mi, m in enumerate(matches):
        for tid in match_teams(m):
            team_match_indices[tid].append(mi)

    for tid, m_indices in team_match_indices.items():
        if len(m_indices) <= max_per_day:
            continue
        for d in days:
            vars_on_day = []
            for mi in m_indices:
                for si, s in enumerate(slots):
                    if s["dayIndex"] == d and (mi, si) in x:
                        vars_on_day.append(x[(mi, si)])
            if len(vars_on_day) > max_per_day:
                model.Add(sum(vars_on_day) <= max_per_day)

    # Hard constraint: knockout / round progression (round r+1 strictly after round r for same stage)
    stage_matches = defaultdict(list)
    for mi, m in enumerate(matches):
        if m.get("stageType") in ("knockout", "final", "third_place") or m.get("nextMatchId"):
            stage_matches[m.get("stageId", "ko")].append(mi)
    match_id_to_idx = {m["id"]: i for i, m in enumerate(matches)}
    for mi, m in enumerate(matches):
        nxt_id = m.get("nextMatchId")
        if nxt_id and nxt_id in match_id_to_idx:
            ni = match_id_to_idx[nxt_id]
            model.Add(m_start[mi] + match_duration + min_rest <= m_start[ni])
        lnxt_id = m.get("loserNextMatchId")
        if lnxt_id and lnxt_id in match_id_to_idx:
            lni = match_id_to_idx[lnxt_id]
            model.Add(m_start[mi] + match_duration + min_rest <= m_start[lni])

    # Optional official assignment with conflict-of-interest & no double-booking
    o_vars: dict[tuple[int, int, int], cp_model.IntVar] = {}
    if assign_officials and officials:
        # Group slots by same (date, startMin) to forbid double-booking
        time_group_slots = defaultdict(list)
        for si, s in enumerate(slots):
            time_group_slots[(s["date"], s["startMin"])].append(si)

        for mi, m in enumerate(matches):
            insts = {
                (teams_by_id.get(tid, {}).get("institution") or "").strip().lower()
                for tid in match_teams(m)
                if teams_by_id.get(tid, {}).get("institution")
            }
            valid_for_match = []
            for si in range(len(slots)):
                if (mi, si) not in x:
                    continue
                s = slots[si]
                for oi, off in enumerate(officials):
                    off_inst = (off.get("institution") or "").strip().lower()
                    if off_inst and off_inst in insts:
                        continue  # Conflict of interest!
                    avail = off.get("availability") or []
                    if avail and not overlaps_window(s["date"], s["startMin"], s["endMin"], avail):
                        continue
                    if overlaps_window(s["date"], s["startMin"], s["endMin"], off.get("blockedWindows") or []):
                        continue
                    v = model.NewBoolVar(f"o_{mi}_{si}_{oi}")
                    model.Add(v <= x[(mi, si)])
                    o_vars[(mi, si, oi)] = v
                    valid_for_match.append(v)
            if not valid_for_match:
                reasons, relaxations = diagnose_infeasibility(
                    matches, teams_by_id, venues, slots, match_duration, changeover, min_rest, max_per_day, officials
                )
                reasons.insert(0, f"No conflict-free official available for match #{m.get('matchNumber', mi + 1)}.")
                return {
                    "feasible": False,
                    "status": "INFEASIBLE",
                    "solveTimeMs": round((time.perf_counter() - t0) * 1000, 2),
                    "assignments": [],
                    "movedCount": 0,
                    "diagnosis": reasons,
                    "relaxations": relaxations,
                }
            model.Add(sum(valid_for_match) == 1)

        # No official double-booked at the same time across venues
        for oi in range(len(officials)):
            for _, si_list in time_group_slots.items():
                concurrent = [
                    o_vars[(mi, si, oi)]
                    for mi in range(len(matches))
                    for si in si_list
                    if (mi, si, oi) in o_vars
                ]
                if len(concurrent) > 1:
                    model.Add(sum(concurrent) <= 1)

    # Objective terms
    obj_terms = []

    # 1. Span minimization (keep tournament compact)
    makespan_day = model.NewIntVar(0, max_day, "makespan_day")
    for mi in range(len(matches)):
        model.Add(makespan_day >= m_day[mi])
    obj_terms.append(makespan_day * 15)

    # 2. Prefer evening & last day for finals / preferred matches
    for mi, m in enumerate(matches):
        is_pref = bool(m.get("isPreferredSlot")) or m.get("stageType") in ("final", "third_place")
        for si in range(len(slots)):
            if (mi, si) not in x:
                continue
            s = slots[si]
            if is_pref:
                if m.get("stageType") == "final" and s["isLastDay"] and s["isEvening"]:
                    obj_terms.append(-50 * x[(mi, si)])
                elif s["isEvening"]:
                    obj_terms.append(-20 * x[(mi, si)])
            # 3. Minimal disruption penalty when rescheduling
            prev = previous_assignments.get(m["id"])
            if prev:
                unchanged = (
                    prev.get("venueId") == s["venueId"]
                    and prev.get("date") == s["date"]
                    and prev.get("start") == s["start"]
                )
                if not unchanged:
                    obj_terms.append(move_penalty * x[(mi, si)])
            # 4. Slight preference for earlier slots to reduce venue idle gaps
            obj_terms.append(s["dayIndex"] * x[(mi, si)])

    # 5. Balance late (evening) slots across teams
    if team_match_indices:
        max_late = model.NewIntVar(0, len(matches), "max_late")
        min_late = model.NewIntVar(0, len(matches), "min_late")
        for tid, m_indices in team_match_indices.items():
            late_vars = [
                x[(mi, si)]
                for mi in m_indices
                for si, s in enumerate(slots)
                if s["isEvening"] and (mi, si) in x
            ]
            t_late = model.NewIntVar(0, len(m_indices), f"late_{tid}")
            model.Add(t_late == (sum(late_vars) if late_vars else 0))
            model.Add(max_late >= t_late)
            model.Add(min_late <= t_late)
        obj_terms.append(12 * (max_late - min_late))

    model.Minimize(sum(obj_terms))

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = time_limit_s
    solver.parameters.num_search_workers = 4
    status = solver.Solve(model)
    elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)

    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        reasons, relaxations = diagnose_infeasibility(
            matches, teams_by_id, venues, slots, match_duration, changeover, min_rest, max_per_day, officials
        )
        return {
            "feasible": False,
            "status": solver.StatusName(status),
            "solveTimeMs": elapsed_ms,
            "assignments": [],
            "movedCount": 0,
            "diagnosis": reasons,
            "relaxations": relaxations,
        }

    assignments = []
    moved_count = 0
    for mi, m in enumerate(matches):
        chosen_si = None
        for si in range(len(slots)):
            if (mi, si) in x and solver.Value(x[(mi, si)]) == 1:
                chosen_si = si
                break
        if chosen_si is None:
            continue
        s = slots[chosen_si]
        assigned_officials = []
        if assign_officials and officials:
            for oi, off in enumerate(officials):
                if (mi, chosen_si, oi) in o_vars and solver.Value(o_vars[(mi, chosen_si, oi)]) == 1:
                    assigned_officials.append(off["id"])
        prev = previous_assignments.get(m["id"])
        moved = bool(
            prev and (
                prev.get("venueId") != s["venueId"]
                or prev.get("date") != s["date"]
                or prev.get("start") != s["start"]
            )
        )
        if moved:
            moved_count += 1
        assignments.append({
            "matchId": m["id"],
            "venueId": s["venueId"],
            "venueName": s["venueName"],
            "date": s["date"],
            "dayIndex": s["dayIndex"],
            "start": s["start"],
            "end": s["end"],
            "officialIds": assigned_officials,
            "moved": moved,
        })

    fairness = compute_fairness_report(assignments, matches_by_id, teams_by_id, slots, venues, evening_start_min)
    return {
        "feasible": True,
        "status": solver.StatusName(status),
        "solveTimeMs": elapsed_ms,
        "assignments": assignments,
        "movedCount": moved_count,
        "fairness": fairness,
        "diagnosis": [],
        "relaxations": [],
    }


def main() -> None:
    raw = sys.stdin.read()
    payload = json.loads(raw) if raw.strip() else {}
    result = solve(payload)
    sys.stdout.write(json.dumps(result))


if __name__ == "__main__":
    main()
