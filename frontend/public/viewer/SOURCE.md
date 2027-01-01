# Viewer source

Forked from the Vande Bharat coach 3D viewer, https://github.com/push04/VBHSRS,
commit d66dd8abe240511e86bc28900e2b8bad360df790 (2026-12-13).

Used and modified with the authors' permission (granted 2026-12-18 for free use).

2027-01-01: the cab front (nose, glasses, lamps, nose cone, front coupler) in
coach/coach.js is taken from RNCC Patna's version of the same viewer,
https://rncc.vercel.app/, used with permission as confirmed by the Nidaan owner,
and changed here: part codes, cards, skirt, roof joint, wipers and the parts
behind the cone. The outline follows ICF sheet TS/DTC-9-0-001 (V2 manual Vol II,
p. 28); how far the cone bulges forward comes from photographs.

2027-01-01, later: the bogie, the driver's desk, the details of the pantograph and
the coupling movement in coach/coupler.js also come from RNCC Patna's version.
Changed here: speed sensors, earthing units and levelling valves stay where the V2
manual puts them (Vol II, pp. 201 and 410-416); two safety ropes per bogie, the
stabiliser beside the traction centre and the 650 mm traction rods follow Vol II,
pp. 202-203 and Vol III Part 1, p. 352. The semi-permanent coupler is drawn from
Vol II, p. 214 and the gangway from p. 219. Values on the cards come only from
the manuals and letters in Nidaan's library. RNCC figures we could not find there
(coupling speed, gathering range, wedge-bolt torque) were left out.

Upstream files copied: coach.html, coach/{coach.css,coach.js,data.js,data2.js}.
Nidaan changes are in viewer-bridge.js and part-panel code, plus small marked
hooks in the original files (search for "NIDAAN"). lib/three-r128.min.js is
three.js r128 (MIT) as served by cdnjs, kept here so the viewer needs no other
site; it is cached as immutable, so a new release needs a new file name. The Sources and Specs tabs
cite the two reference presentations the technical data comes from; the
Maintenance Assistant's library manuals remain the authority for values and
procedures.
