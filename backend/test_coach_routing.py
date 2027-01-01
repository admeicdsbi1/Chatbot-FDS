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

# Fault codes: a bare number finds the passage that lists it.
fc = {"text": "2.260 Cock Opened Fault Code: 1061 , 5157 Location: DTC", "coach_type": ["Vande Bharat"]}
other = {"text": "Keep the cock open.", "coach_type": ["Vande Bharat"]}
rag.chunks = [other, fc]
rag.fault_code_index = {"1061": {1}, "5157": {1}, "750": {1}, "2023": {1}, "12": {1}}
a = rag.asked_fault_codes
check("code by number", a("TCMS fault code 1061 ka matlab kya hai?") == ["1061"])
check("code no. form", a("code no. 5157") == ["5157"])
check("number before the word", a("1061 fault aaya hai") == ["1061"])
check("code not in the library", a("fault code 9999") == [])
check("a voltage is not a code", a("fault at 750 V supply") == [])
check("a decimal is not a code", a("fault, pressure 1061.5") == [])
check("a year is not a code", a("TCMS faults in 2023") == [])
check("a year-like code is, after 'code'", a("fault code 2023") == ["2023"])
check("a small number needs 'code'", a("12 faults today") == [] and a("code 12") == ["12"])
check("no fault word, no code", a("coach 1061 ka drawing") == [])
g = rag._fault_code_first
res = [(0.9, other), (0.1, fc)]
q = "fault code 1061"
check("listed passage goes first, once", [c for _, c in g(q, res, "Vande Bharat", None, None)] == [fc, other])
check("added when search missed it", [c for _, c in g(q, [(0.9, other)], None, None, None)] == [fc, other])
check("another coach keeps its order", g(q, res, "LHB", None, None) == res)
check("another maker's code keeps its order", g(q, res, None, "Knorr", None) == res)
check("no results is safe", [c for _, c in g(q, [], None, None, None)] == [fc])

print(f"\n{len(_fails)} failure(s)")
sys.exit(1 if _fails else 0)
