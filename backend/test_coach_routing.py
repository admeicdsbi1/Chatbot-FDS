"""
Tests for coach-type routing (rag.detect_query_coach, rag._coach_factor) after
the Sleeper / Vande Metro coach types were added. No network, no KB load.
Run:  python backend/test_coach_routing.py    (no pytest needed)
"""
import sys
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

import rag

_fails = []


def check(name, cond):
    print(("  ok  " if cond else " FAIL ") + name)
    if not cond:
        _fails.append(name)


d = rag.detect_query_coach
check("sleeper named in full", d("Vande Bharat Sleeper SS-1 periodicity") == "Vande Bharat Sleeper")
check("VB sleeper abbreviation", d("vb sleeper brake pad thickness") == "Vande Bharat Sleeper")
check("plain Vande Bharat stays chair car", d("Vande Bharat SS-1 periodicity") == "Vande Bharat")
check("T-18 stays chair car", d("T-18 wheel diameter") == "Vande Bharat")
check("Namo Bharat is Vande Metro", d("Namo Bharat rapid rail coupler") == "Vande Metro")
check("Vande Metro by name", d("vande metro bogie") == "Vande Metro")
check("bare 'sleeper' is not VB Sleeper", d("sleeper coach brake block") is None)
check("LHB sleeper is LHB", d("LHB sleeper coach brake") == "LHB")
check("Amrit Bharat unchanged", d("amrit bharat coupler") == "Amrit Bharat")

f = rag._coach_factor
vb = {"coach_type": ["Vande Bharat"]}
vbs = {"coach_type": ["Vande Bharat Sleeper"]}
vm = {"coach_type": ["Vande Metro"]}
common = {"coach_type": ["common"]}
check("sleeper query boosts sleeper doc", f(vbs, "Vande Bharat Sleeper") == 1.5)
check("sleeper query keeps chair-car VB doc neutral", f(vb, "Vande Bharat Sleeper") == 1.0)
check("chair-car query demotes sleeper doc", f(vbs, "Vande Bharat") == 0.4)
check("chair-car query demotes Metro doc", f(vm, "Vande Bharat") == 0.4)
check("Metro query demotes chair-car doc", f(vb, "Vande Metro") == 0.4)
check("common doc never demoted", f(common, "Vande Bharat Sleeper") == 1.0)
check("no query coach -> neutral", f(vbs, None) == 1.0)

print(f"\n{len(_fails)} failure(s)")
sys.exit(1 if _fails else 0)
