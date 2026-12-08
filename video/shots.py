"""Shot list: every visual is anchored to a phrase of the voiceover. Outputs shots.json."""
import json, re, os
HERE = os.path.dirname(os.path.abspath(__file__))
W = json.load(open(os.path.join(HERE, "words.json")))
N = [w["n"] for w in W]
AUDIO_END = W[-1]["t1"]
TAIL = 5.0                      # end card after the voice
TOTAL = round(AUDIO_END + TAIL, 2)

def norm(x): return re.sub(r"[^a-z0-9']", "", x.lower())
_cursor = [0]
def at(phrase, end=False, after=None):
    """Time of the first occurrence of phrase at/after the cursor (or after a time)."""
    toks = [norm(p) for p in phrase.replace("-", " ").split() if norm(p)]
    start = _cursor[0] if after is None else next(i for i, w in enumerate(W) if w["t0"] >= after)
    for i in range(start, len(N) - len(toks) + 1):
        if N[i:i + len(toks)] == toks:
            return W[i + len(toks) - 1]["t1"] if end else W[i]["t0"]
    raise SystemExit(f"phrase not found: {phrase!r}")

SHOTS = []
def shot(phrase, kind, lead=0.25, **p):
    t = 0.0 if phrase is None else max(0.0, at(phrase) - lead)
    if phrase is not None:
        _cursor[0] = next(i for i, w in enumerate(W) if w["t0"] >= t)
    SHOTS.append({"start": round(t, 3), "kind": kind, "p": p})
    return t
def A(phrase, end=False):  # absolute time for an in-shot cue, searched from current shot
    return round(at(phrase, end=end), 3)

CH = lambda n, name: {"n": n, "name": name}

# ---------------- SCENE 1 — hook ----------------
shot(None, "fall", z0=0.30, z1=0.55, spin=0.35, cap={"t": "24 December 1971", "s": "Over the Peruvian Amazon", "at": 1.2, "dur": 6})
shot("She wasn't inside an airplane anymore", "fall", z0=0.5, z1=0.9, spin=0.45)
shot("Below her was the canopy", "fall", z0=0.85, z1=1.5, spin=0.5,
     cap={"t": "≈ 3,000 m", "s": "nearly two miles, by most accounts", "at": A("about three thousand meters"), "dur": 6})
shot("She should have died", "card", bg="storm", lines=[
    {"text": "92", "style": "huge", "at": A("She should have died")},
    {"text": "PEOPLE ON BOARD", "style": "kicker", "at": A("She should have died") + 0.2},
    {"text": "91 did not survive", "style": "mid", "at": A("Ninety-one")}])
shot("Her name was Juliane Koepcke", "jungle", mood="dim", seat=True, zoom=0.06,
     cap={"t": "Juliane Koepcke", "s": "17 years old", "at": A("Juliane Koepcke") + 0.3, "dur": 7})
shot("She had a broken collarbone", "card", bg="jungle", layout="left", lines=[
    {"text": "WHAT SHE HAD", "style": "kicker", "at": A("She had a broken collarbone")},
    {"text": "A broken collarbone", "style": "item", "at": A("broken collarbone")},
    {"text": "No glasses", "style": "item", "at": A("lost her glasses")},
    {"text": "One sandal", "style": "item", "at": A("one sandal")},
    {"text": "A short, sleeveless dress", "style": "item", "at": A("sleeveless dress")},
    {"text": "No one knew where she was", "style": "itemred", "at": A("no one in the world")}])
shot("What kept her alive", "card", bg="jungle", lines=[
    {"text": "11", "style": "huge", "at": A("eleven days")},
    {"text": "DAYS ALONE IN THE RAINFOREST", "style": "kicker", "at": A("eleven days") + 0.3},
    {"text": "Not luck. Simple rules.", "style": "mid", "at": A("set of simple rules")}])
shot("One of them had been sitting", "seats", zoom=True, mother=A("right next to her"))

# ---------------- SCENE 2 — Panguana ----------------
shot("To understand how a teenager", "title", lead=0.6, chapter=CH(1, "Panguana"))
shot("Juliane was born in Lima", "map", view=[-82, -19, -68, 0], to=[-80.5, -15, -71, -5],
     markers=[{"ll": [-77.04, -12.05], "label": "Lima", "sub": "born 1954", "at": A("Lima, Peru")}])
shot("Her father, Hans-Wilhelm Koepcke", "card", bg="jungle", lines=[
    {"text": "HER PARENTS", "style": "kicker", "at": A("Hans-Wilhelm")},
    {"text": "Hans-Wilhelm Koepcke", "style": "mid", "at": A("Hans-Wilhelm")},
    {"text": "zoologist · animals of the rainforest", "style": "small", "at": A("studied the animals")},
    {"text": "Maria Koepcke", "style": "mid", "at": A("Her mother, Maria")},
    {"text": "ornithologist · birds", "style": "small", "at": A("ornithologist")}])
shot("In nineteen sixty-eight", "map", view=[-80.5, -15, -71, -5], to=[-78.3, -12.8, -72.8, -7.6],
     markers=[{"ll": [-77.04, -12.05], "label": "Lima", "at": 0},
              {"ll": [-74.93, -9.61], "label": "Panguana", "sub": "research station · 1968 · approx.", "at": A("research station"), "accent": True}],
     labels=[{"ll": [-74.4, -9.95], "text": "Yuyapichis River (approx.)", "at": A("Yuyapichis")}])
shot("For Juliane, the jungle", "jungle", mood="day", rays=True, zoom=0.08)
shot("There were rules", "jungle", mood="day", rays=True, water=True, pan=-1)
shot("One of those rules came from her father", "jungle", mood="dim", water=True, zoom=0.05)
shot("If you are ever lost", "stream", lines=[
    {"text": "FIND WATER.", "at": A("find water")},
    {"text": "FOLLOW IT DOWNSTREAM.", "at": A("Follow it downstream")}],
    labels=[{"text": "stream", "f": 0.15, "at": A("A small stream")},
            {"text": "bigger stream", "f": 0.45, "at": A("bigger one leads")},
            {"text": "river", "f": 0.75, "at": A("to a river")},
            {"text": "people", "f": 0.98, "at": A("where people live")}])
shot("She filed that away", "jungle", mood="dusk", zoom=0.06)

# ---------------- SCENE 3 — Christmas Eve ----------------
shot("December, nineteen seventy-one", "card", bg="dark", chapter=CH(2, "Christmas Eve"), lines=[
    {"text": "DECEMBER 1971", "style": "kicker", "at": A("December, nineteen")},
    {"text": "23 December", "style": "big", "at": A("graduation was")},
    {"text": "graduation in Lima", "style": "small", "at": A("graduation was") + 0.3},
    {"text": "Christmas at Panguana with her father", "style": "small", "at": A("spend Christmas")}])
shot("That meant flying on Christmas Eve", "card", bg="dark", lines=[
    {"text": "24 December 1971", "style": "big", "at": A("Christmas Eve")},
    {"text": "CHRISTMAS EVE", "style": "kicker", "at": A("Christmas Eve") + 0.3}])
shot("The flight was LANSA", "map", view=[-80.5, -15, -71, -5], to=[-79, -14, -72, -6.5],
     markers=[{"ll": [-77.04, -12.05], "label": "Lima", "at": 0},
              {"ll": [-74.55, -8.38], "label": "Pucallpa", "sub": "edge of the Amazon", "at": A("to Pucallpa")}],
     routes=[{"from": [-77.04, -12.05], "to": [-74.55, -8.38], "at": A("from Lima"), "dur": 4, "label": "LANSA 508"}])
shot("LANSA was a Peruvian airline", "map", view=[-79, -14, -72, -6.5], to=[-79, -15, -70.5, -7],
     markers=[{"ll": [-77.04, -12.05], "label": "Lima", "at": 0},
              {"ll": [-74.55, -8.38], "label": "Pucallpa", "at": 0},
              {"ll": [-71.97, -13.53], "label": "Cusco", "sub": "1970 · LANSA crash", "at": A("near Cusco"), "red": True}],
     routes=[{"from": [-77.04, -12.05], "to": [-74.55, -8.38], "at": -5, "dur": 0.1}])
shot("The aircraft for flight", "plane", lines=[
    {"text": "LOCKHEED L-188 ELECTRA", "style": "kicker", "at": A("Lockheed Electra")},
    {"text": "four-engine turboprop", "style": "small", "at": A("four-engine")},
    {"text": "92 on board", "style": "big", "at": A("ninety-two people")},
    {"text": "86 passengers · 6 crew", "style": "small", "at": A("Eighty-six")}])
shot("It was the day before Christmas", "sky", storm=0, plane=True, clouds=1)
shot("Juliane had a window seat", "seats", zoom=True, mother=A("Her mother sat"))
shot("The departure ran hours late", "sky", storm=0, plane=True, mountains=True)
shot("over the Andes", "sky", storm=0.15, stormTo=0.4, plane=True, mountains=True)
shot("And then, somewhere ahead", "sky", storm=0.4, stormTo=0.95, plane=True, wall=True)

# ---------------- SCENE 4 — The storm ----------------
FL1 = A("The Electra flew into")
shot("The Electra flew into a thunderstorm", "sky", storm=1, plane=True, rain=1, shake=0.5,
     chapter=CH(3, "The Storm"), flash=[FL1 + 2.0])
shot("Juliane later described", "window", storm=1, shake=1, flash=[A("lightning flashing"), A("The daylight") + 0.6, A("People were screaming")])
shot("And in the middle of all that noise", "window", storm=1, shake=0.6, dark=True, flash=[A("very quietly") + 0.5])
shot("That's the end", "quote", lead=0.4, text="“That's the end.\nIt's all over.”", attrib="Maria Koepcke — as Juliane remembers it")
LS = A("Then lightning struck")
shot("Then lightning struck the right wing", "sky", lead=0.1, storm=1, plane=True, rain=1, shake=1, flash=[A("lightning struck") + 0.15, A("right wing") + 0.2], breakup=A("right wing") + 0.25)
shot("What happened next took seconds", "sky", storm=1, rain=0.6, debris=True, flash=[A("broke apart") + 0.1], quiet=A("Suddenly there was wind"))
shot("She was still belted into her seat", "fall", z0=0.35, z1=0.8, spin=0.8, dark=0.35)
shot("Then she lost consciousness", "black", lead=0.0)
shot("No one knows exactly", "canopyx", lead=0.6, lines=[
    {"text": "HYPOTHESIS", "style": "kicker", "at": A("The most common explanation")},
    {"text": "Dense, layered canopy broke the fall", "style": "small", "at": A("thick, layered rainforest")},
    {"text": "No one can fully explain it", "style": "small", "at": A("nobody can fully explain")}])

# ---------------- SCENE 5 — Alone ----------------
shot("When she came to", "jungle", mood="dim", mist=1, zoom=0.05, chapter=CH(4, "Alone"),
     cap={"t": "25 December 1971", "s": "Christmas Day", "at": A("Christmas Day"), "dur": 5})
shot("She was lying on the forest floor", "jungle", mood="dim", seat=True, zoom=0.07)
shot("She started to take stock", "card", bg="jungle", layout="left", lines=[
    {"text": "INJURIES", "style": "kicker", "at": A("take stock")},
    {"text": "Broken collarbone", "style": "item", "at": A("collarbone was broken")},
    {"text": "Concussion", "style": "item", "at": A("concussion")},
    {"text": "One eye swollen almost shut", "style": "item", "at": A("One eye")},
    {"text": "Deep cut on her arm", "style": "item", "at": A("deep cut")},
    {"text": "Glasses lost — very nearsighted", "style": "item", "at": A("Her glasses were gone")},
    {"text": "One sandal missing", "style": "item", "at": A("sandals was missing")}])
shot("The first thing she did", "jungle", mood="dim", mist=1, zoom=0.04, pan=1)
shot("Picture that morning", "jungle", mood="dim", rays=True, up=True, zoom=0.06)
shot("Among the debris", "card", bg="jungle", lines=[
    {"text": "FOOD", "style": "kicker", "at": A("bag of sweets") - 0.8},
    {"text": "one small bag of sweets", "style": "mid", "at": A("bag of sweets")},
    {"text": "the only food she would have", "style": "small", "at": A("only food")}])
shot("Then she heard something", "aerial", plane=True)
shot("But Juliane was under the canopy", "jungle", mood="dim", up=True, rays=True, zoom=0.05)
shot("So she was left with a choice", "card", bg="jungle", split=[
    {"text": "STAY", "sub": "near the wreck, and hope", "at": A("Stay near")},
    {"text": "MOVE", "sub": "", "at": A("Or move")}])
shot("And that's when she heard it", "jungle", mood="dim", water=True, zoom=0.07)

# ---------------- SCENE 6 — Follow the water ----------------
shot("Juliane found a tiny stream", "jungle", mood="day", water=True, figure=True, rays=True, chapter=CH(5, "Follow the Water"),
     cap={"t": "Follow the water.", "s": "Downstream.", "at": A("Follow the water"), "dur": 4})
shot("A lot of the time", "river", mood="day", figure=True, narrow=True)
shot("She knew the river had its own dangers", "river", mood="dim", narrow=True,
     cap={"t": "Caimans · stingrays", "s": "the river had its own dangers", "at": A("Caimans"), "dur": 5})
shot("She didn't touch the fruit", "jungle", mood="dim", zoom=0.05, pan=-1,
     cap={"t": "No fruit she couldn't identify", "s": "and without glasses, she couldn't be sure of anything", "at": A("didn't touch the fruit") + 0.5, "dur": 7})
shot("The rain kept coming", "jungle", mood="night", rain=1, insects=True)
shot("Think about what that means", "card", bg="night", lines=[
    {"text": "No radio.", "style": "mid", "at": A("No radio")},
    {"text": "No map.", "style": "mid", "at": A("No map")},
    {"text": "No idea if anyone was still looking.", "style": "mid", "at": A("No idea whether")}])
shot("Just a seventeen-year-old", "river", mood="dusk", figure=True, narrow=True)
shot("At one point, she came across", "jungle", mood="dim", seat=True, seatTilt=0.5, zoom=0.04, mist=1)
shot("Not long after, the sound", "aerial", plane=True, planeAway=True)
shot("She was on her own", "jungle", mood="night", zoom=0.05)
shot("But the real danger", "card", bg="night", lines=[
    {"text": "THE REAL DANGER", "style": "kicker", "at": A("the real danger")},
    {"text": "Her own arm.", "style": "bigred", "at": A("Her own arm")}])

# ---------------- SCENE 7 — The boat ----------------
shot("Flies had laid their eggs", "card", bg="dark", chapter=CH(6, "The Boat"), lines=[
    {"text": "THE WOUND", "style": "kicker", "at": A("Flies had laid")},
    {"text": "Fly larvae in an open cut", "style": "mid", "at": A("laid their eggs")},
    {"text": "Untreated, in the tropics:", "style": "small", "at": A("In the tropics")},
    {"text": "severe infection", "style": "smallred", "at": A("severe infection")},
    {"text": "possibly losing the arm", "style": "smallred", "at": A("losing the arm")},
    {"text": "No medicine. No bandage. Nothing.", "style": "small", "at": A("No medicine")}])
shot("So she kept walking", "stream", lines=[], labels=[
    {"text": "stream", "f": 0.15, "at": A("the stream became")},
    {"text": "creek", "f": 0.45, "at": A("a creek")},
    {"text": "river", "f": 0.8, "at": A("became a river")}])
shot("She was getting weaker", "river", mood="dim", figure=True)
shot("Every step was a decision", "river", mood="dusk", figure=True)
shot("On the tenth day", "card", bg="river", lines=[
    {"text": "DAY", "style": "kicker", "at": A("tenth day")},
    {"text": "10", "style": "huge", "at": A("tenth day")}])
shot("A boat", "river", lead=0.4, mood="day", boat=True, shelter=True, zoom=0.05)
shot("She has said she thought", "river", mood="day", boat=True, shelter=True, zoom=0.08, closer=True)
shot("But by the boat, there was fuel", "card", bg="river", lines=[
    {"text": "GASOLINE", "style": "big", "at": A("Gasoline")},
    {"text": "poured straight into the wound", "style": "small", "at": A("poured it straight")}])
shot("It must have been agony", "jungle", mood="dim", zoom=0.04, tint="red")
shot("Then she lay down in the shelter", "river", mood="dusk", shelter=True, boat=True)

# ---------------- SCENE 8 — Voices ----------------
shot("The next day, she heard voices", "river", mood="dawn", shelter=True, boat=True, chapter=CH(7, "Voices"),
     cap={"t": "Day 11", "s": "", "at": A("The next day") + 0.3, "dur": 4})
shot("A group of local lumbermen", "river", mood="day", shelter=True, boat=True, men=True, zoom=0.05)
shot("Juliane spoke to them", "card", bg="river", lines=[
    {"text": "She spoke to them in Spanish.", "style": "mid", "at": A("in Spanish")},
    {"text": "She told them who she was.", "style": "small", "at": A("who she was")}])
shot("The men tended to her injuries", "map", view=[-78.5, -12.8, -72, -7], to=[-76.4, -10.4, -73.6, -7.8],
     markers=[{"ll": [-74.55, -8.38], "label": "Pucallpa", "at": 0},
              {"ll": [-74.71, -8.93], "label": "Tournavista", "sub": "lumber station", "at": A("Tournavista")},
              {"ll": [-74.55, -8.38], "label": "", "sub": "hospital · her father", "at": A("hospital in Pucallpa"), "accent": True}],
     routes=[{"from": [-74.95, -9.35], "to": [-74.71, -8.93], "at": A("canoe"), "dur": 5, "dash": True, "label": "≈ 7 h by canoe"},
             {"from": [-74.71, -8.93], "to": [-74.55, -8.38], "at": A("local pilot"), "dur": 2.5, "label": "flown"}],
     note="Route shown is schematic")
shot("And in Pucallpa, her father", "card", bg="warm", lines=[
    {"text": "PUCALLPA", "style": "kicker", "at": A("And in Pucallpa")},
    {"text": "Her father was waiting.", "style": "big", "at": A("father was waiting")}])
shot("Eleven days after the crash", "card", bg="warm", lead=0.4, lines=[
    {"text": "11 days", "style": "big", "at": A("Eleven days after")},
    {"text": "the only survivor of Flight 508", "style": "small", "at": A("only survivor")},
    {"text": "1 of 92", "style": "mid", "at": A("out of the jungle")}])

# ---------------- SCENE 9 — Aftermath ----------------
shot("But the story didn't end", "jungle", mood="dim", mist=1, zoom=0.04, chapter=CH(8, "Aftermath"))
shot("On January twelfth", "card", bg="dark", lines=[
    {"text": "12 January 1972", "style": "big", "at": A("January twelfth")},
    {"text": "Maria Koepcke's body is found", "style": "small", "at": A("her body was found")}])
shot("And then came an even harder detail", "card", bg="jungle", lines=[
    {"text": "ACCORDING TO LATER REPORTS", "style": "kicker", "at": A("According to later reports")},
    {"text": "up to 14", "style": "big", "at": A("fourteen")},
    {"text": "may have survived the crash itself", "style": "small", "at": A("survived the initial crash")},
    {"text": "and died before anyone could reach them", "style": "small", "at": A("only to die")}])
shot("There's one more strange thread", "card", bg="dark", lines=[
    {"text": "WERNER HERZOG", "style": "kicker", "at": A("Werner Herzog")},
    {"text": "in Peru scouting for “Aguirre, the Wrath of God”", "style": "small", "at": A("scouting locations")},
    {"text": "booked on the same flight", "style": "mid", "at": A("booked on that same flight")},
    {"text": "a last-minute change of plans", "style": "small", "at": A("last-minute change")}])
shot("Years later, in nineteen ninety-eight", "seats", zoom=False, year=True, mother=None,
     lines=[{"text": "1998 · “WINGS OF HOPE”", "style": "kicker", "at": A("nineteen ninety-eight")},
            {"text": "Seat 19F — again", "style": "mid", "at": A("sat once again")}])

# ---------------- SCENE 10 — Why her? ----------------
shot("You might expect someone", "jungle", mood="day", rays=True, zoom=0.06, chapter=CH(9, "Why Her?"))
shot("She moved to Germany", "timeline", items=[
    {"label": "Kiel", "sub": "biology", "at": A("University of Kiel")},
    {"label": "Munich", "sub": "doctorate · bats", "at": A("doctorate in Munich")},
    {"label": "Dr. Juliane Diller", "sub": "", "at": A("Juliane Diller")},
    {"label": "Panguana", "sub": "back where it began", "at": A("she took over")}])
shot("In two thousand eleven", "book", lines=[
    {"text": "2011", "style": "kicker", "at": A("two thousand eleven")},
    {"text": "When I Fell From the Sky", "style": "mid", "at": A("When I Fell")},
    {"text": "memoir · English edition title", "style": "small", "at": A("When I Fell") + 0.5}])
shot("She has said for years", "card", bg="night", lines=[
    {"text": "Why her?", "style": "big", "at": A("Why her")},
    {"text": "Why was she the only one who lived?", "style": "small", "at": A("only one who lived")}])
shot("She never found an answer", "jungle", mood="dusk", zoom=0.05)
shot("But her story does leave", "jungle", mood="day", water=True, rays=True, zoom=0.05)
shot("two scientists had taught", "card", bg="jungle", lines=[
    {"text": "Follow the water.", "style": "mid", "at": A("Follow the water")},
    {"text": "Trust what you know, and nothing you don't.", "style": "mid", "at": A("Trust what you know")},
    {"text": "Keep moving.", "style": "mid", "at": A("Keep moving")}])
shot("She was seventeen, injured", "river", mood="dawn", zoom=0.06)
SHOTS.append({"start": round(AUDIO_END + 0.3, 3), "kind": "card", "p": {"bg": "dark", "lines": [
    {"text": "LANSA FLIGHT 508", "style": "kicker", "at": AUDIO_END + 0.6},
    {"text": "24 December 1971", "style": "mid", "at": AUDIO_END + 0.9},
    {"text": "92 on board · 1 survivor", "style": "small", "at": AUDIO_END + 1.3}]}})

for i, s in enumerate(SHOTS):
    s["end"] = SHOTS[i + 1]["start"] if i + 1 < len(SHOTS) else TOTAL
    s["id"] = i
    assert s["end"] > s["start"], (i, s)
json.dump({"total": TOTAL, "fps": 24, "shots": SHOTS}, open(os.path.join(HERE, "shots.json"), "w"), indent=0, ensure_ascii=False)
lens = [s["end"] - s["start"] for s in SHOTS]
print(len(SHOTS), "shots, total", TOTAL, "s; shortest", round(min(lens), 2), "longest", round(max(lens), 2))
for s in SHOTS:
    if s["end"] - s["start"] < 2.5: print("  short:", s["id"], s["kind"], round(s["end"] - s["start"], 2))
