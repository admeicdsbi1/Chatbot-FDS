"""The words a Vande Bharat part goes by, shared by the chat's part chips
(case_index.parts_in) and the 3D viewer's manual map (ingest/build_part_refs.py),
so a part is recognised by the same names in a question, a case and a manual.

A part is named by
  - the head phrase of its catalogue name ("Axle boxes with ..." -> axle box),
  - an acronym in its name that no other part's name carries (RMPU, VCB),
  - the hand-kept synonyms in parts.json (synonyms_en, synonyms_hi): the words
    the manuals use, each checked to occur in the Vande Bharat passages.
English phrases match across spaces and hyphens and in the plural; acronyms of
one or two letters (TM) match in capitals only, so ordinary words are not taken
for them."""
import re

_ACRONYM = re.compile(r"\b[A-Z]{3,}\b")


def _phrase(s):
    s = s.strip()
    if re.fullmatch(r"[A-Z0-9]{1,2}", s):
        return "(?-i:" + re.escape(s) + ")s?"
    if not re.search(r"[A-Za-z]", s):          # Hindi and other scripts: as written
        return re.escape(s)
    body = r"[\s-]+".join(map(re.escape, re.split(r"[\s-]+", s)))
    return body + (r"(?:e?s)?" if re.search(r"[A-Za-z]$", s) else "")


class Matcher:
    def __init__(self, parts):
        self.parts = parts
        count = {}
        for p in parts:
            for a in set(_ACRONYM.findall(p["name"])):
                count[a] = count.get(a, 0) + 1
        self._unique = {a for a, n in count.items() if n == 1}
        self.regex = {}
        for p in parts:
            al = self.aliases(p)
            if al:
                self.regex[p["part_id"]] = re.compile(r"(?<![\w-])(?:" + "|".join(al) + r")(?![\w-])", re.I)

    def aliases(self, p):
        """Regex alternatives that name part `p`."""
        name = p["name"]
        head = re.split(r"\s*\(|\s+with\s+|\s+and\s+|,|:|\s+/\s+", name)[0].strip()
        out = []
        if len(head) >= 8 and (" " in head or "-" in head):
            words = head.lower().split()
            last = words[-1]
            last = last[:-2] if re.search(r"(x|sh|ch)es$", last) else last[:-1] if last.endswith("s") and not last.endswith("ss") else last
            out.append(r"[\s-]+".join(map(re.escape, words[:-1] + [last])) + r"(?:e?s)?")
        out += [re.escape(a) for a in _ACRONYM.findall(name) if a in self._unique]
        out += [_phrase(s) for s in p.get("synonyms_en", []) + p.get("synonyms_hi", []) if s.strip()]
        return list(dict.fromkeys(out))

    def find(self, text):
        """Part ids named in `text`, in order of first mention."""
        found = [(m.start(), pid) for pid, rx in self.regex.items() if (m := rx.search(text or ""))]
        return [pid for _, pid in sorted(found)]
