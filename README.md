# Løype Tycoon

A gently satirical ski-trail tycoon game set in the forests north of Oslo. Plan, build and
groom cross-country tracks, keep the skiers happy, and survive rival trail clubs, thaw
in January and people driving their cars in your tracks.

**▶ [Play it in the browser](https://torstei.github.io/loype-tycoon/)** — no install; it runs on a
computer, a tablet or a phone.

Real places, invented organisations.

## Layout

- `game/` — the game: TypeScript, PixiJS, Vite.
- `tools/mapgen/` — turns OpenStreetMap and Kartverket elevation data into a tile map.
- `game/public/maps/` — generated maps (committed, so the game runs without the Python tooling).
- `models/` — 3D models in [sculta](https://github.com/wrong-nebula/sculta), packed into the game by
  scripts in `tools/` (the output is committed, so building the game does not need sculta).

The Hakadal map covers 10×10 km. The detailed landscape is drawn in chunks of 50×50 tiles as
they come into view, and the least recently seen are dropped again, so a large map neither
takes long to load nor holds the whole landscape in memory; the overview map stands in until
a chunk is ready. The overview is a winter board-game map: snowy forest, frozen lakes, and
ground too steep for the snowcat shaded with fall lines, as on the detail map.

## Running the game

```sh
cd game
npm install
npm run dev
```

Controls (press `H` in the game for the full list):

- **Where it all starts**: the game opens by choosing where the club keeps its garage —
  anywhere near a station, car park or residential area (shown as green rings). The first
  garage is free, since the club already owns Gamle Gunnar. Time stands still until the first
  track is laid, then starts by itself; while paused, a banner says so and resumes on a click.
  Keyboard players can walk the crew there and press Enter.
- **Track grows from the network**, as in the old tycoon games: the first track starts at the
  garage, and every new piece after that has to connect to track you already have. With the
  build tool, loose ends of the network are marked so they show at any zoom. Nothing is built
  until a plan is confirmed with its green button, whose label varies ("Kjør på!", "Jadda!",
  "LØØØØYPE!"; "Bruk penger" when it is expensive). A mouse drag draws the plan by hand; one started
  up to three tiles from the network is linked to it with a straight piece of track (as long
  as that piece crosses no road or railway). A click or tap further away, up to 30 tiles from
  the network, plans a route there: the cheapest way, winding around houses, ground too steep
  for the snowcat and costly crossings, using an existing bridge or underpass where there is
  one. Beyond that it is refused, with an arrow to the nearest track. When a tile is refused (a house, a built-up area, too steep, not enough
  money), the reason pops up on the map beside it. Track can be removed anywhere, which saves grooming diesel on stretches
  nobody uses.
- **Keyboard track laying**, as in the old tycoon games: Num Lock or `T` toggles
  tråkkemodus; numpad 1–9, or Q W E / A D / Z X C on keyboards without a numpad, walk the
  track crew in eight directions, laying track when tråkkemodus is on. Backspace removes
  the track under the crew. The crew follows the mouse: clicking a tile puts it there, and
  after a drag it stands at the end of the new track, so clicking anywhere on the network
  and walking off with the keypad makes a branch.
- **Tool menu**: the one tool button in the toolbar ("⛷ Bygg løype ▾", showing the current
  tool) chooses what to build — track, garage, dugnadskoie or staffed cabin, with prices — and a
  click on the map builds it. The same menu holds 👀 Se deg rundt and the bulldozer (Riv løype).
  Keys `2`, `4`, `5`, `6` pick the builds; `1` looks, `3` removes track.
- **Mouse**: left-drag paints track (tool 2) or removes it (tool 3); right-drag pans; the
  wheel steps through the zoom levels. On a touchpad, pinch zooms and two-finger scroll pans.
- **Time**: Space pauses, `,`/`.` slow down / speed up (1×–16×; a game day is about five
  minutes at 1×). A season starts on 1 December and lasts until the snow is gone from the
  tracks (see [Seasons](#seasons)).
- **Crossings**: when a track reaches a road, a dialog offers a level crossing (cheap, but
  skiers have to take their skis off and the snowcat cannot groom asphalt), a culvert or a
  bridge. How much it matters depends on the road: crossing a quiet local road on the level
  is no bother, a county road costs a little goodwill, and crossing Rv. 4 is an adventure —
  skiers queue for a gap, the snowcat waits too and now and then holds up the trucks, and
  culverts and bridges there cost about twice as much.
- **Gjøvikbanen** can only be got past where there is already a way: an existing bridge or
  underpass (🌉) or a level crossing (🚧), all taken from the OSM data and marked with a sign
  on the map at every zoom level, since they decide which side of the railway a club can
  reach. Anywhere else costs a new underpass at 120 000 kr. At a level crossing the skiers and
  the snowcat wait for the barriers; through a bridge or underpass that carries a road the
  track has to share the asphalt, priced and felt like crossing that road. Roads and forest
  roads can be followed however steep the hillside beside them. Steep ground shows on the
  map: hillsides get harder light and shadow, ground over 25 % gets short strokes pointing
  downhill, and ground over 40 %, too steep for the snowcat, gets streaks down the fall line.
- **Forest roads**: the gated gravel roads in the forest lie under snow in winter and make
  ready-made track, at 50 kr a tile. The landowner ploughs some of them for logging, and which
  ones changes from winter to winter, following its published brøytekart for 2023/24, 2024/25
  and 2026/27 (a winter without one follows one of those). A ploughed forest road is a quiet
  road to cross. When a new season ploughs a road the club had track along, that track is
  gone and the season opens by saying so; short crossings over it become level crossings. The
  winter's first Varingen covers the brøytekart, and now and then someone in the local group
  who skied in along a forest road with the kids comes back to find it ploughed, and is not
  pleased; the locals explain what the roads are for.
- **Grooming**: tool `4` places another garage next to the track, with a new machine
  (80 000 kr). Machines go out when tracks need it (by default only at night),
  groom their way round the network and drive home. Diesel is paid per tile groomed.
  Under Løypemaskiner, 🔁 Auto / ✋ På vent switches a machine between going out by itself
  and staying in the garage to save diesel; ▶ Kjør ut sends it out for one shift at any
  hour, and ⏹ Hjem calls it back.
- **Grooming map**: `G` (or 🕑 Sist preppet) colours every stretch by how long since a
  snowcat was last along it — under 6 hours, 6–24 hours, 1–3 days, over 3 days, never.
- `+`/`-` or PageUp/PageDown zoom (the outermost two levels show the overview map); arrow
  keys pan; `1`–`4` pick the mouse tool; `N` hides or shows precipitation. Click a moose.

Skiers set out from stations (a group off every hourly train), car parks and residential
areas, once a track passes within reach (a green ⛷ marks connected trailheads). How many
come depends on weekday, holidays, daylight, weather, network length and the club's
reputation. Families, fitness skiers and lycra racers want different trip lengths and
standards; they pick their own loops, wear the track, say what they think, and on the way
home Vipps a donation or join as members according to how happy they were. Their
satisfaction moves the reputation. Each day ends with a summary of skiers, income and
diesel.

After dark the keen ones still come — weekday evenings especially — with headlamps
lighting the snow ahead of them.

Every morning at 07:00 the club publishes a **føremelding** (`F`, or the 📰 button): which
areas were groomed overnight, how each area is, warnings, snow depth, the forecast, a wax
recommendation and what the local Facebook group made of yesterday. The day's report can be
made rosier (“Pynt på den ✨”): more skiers come, but if the tracks disappoint them it costs
more satisfaction and reputation, and the Facebook group will remember.

Moose keep to the remote parts of the map, away from houses, roads and the railway. When one
comes across a groomed track out there it often follows it for a while, leaving hoofprints
in the corduroy until the snowcat has been along again; tracks close to the village are
rarely visited. Moose are shy, too: a stretch that sees a lot of skiers is mostly left
alone, and a moose that meets skiers on the track heads back into the trees. Skiers and the føremelding both have opinions about it.

Early in the morning and late in the evening, a red-bearded man skijors through the valley
with his two huskies, Manu and Nanook. Click them.

Weather is generated per season: temperature with a seasonal curve, fronts and daily
swings, snow and rain. Two snowpacks, one on the valley floor and one at the height of
Varingskollen, set the snow depth at every height: higher up it is colder, so more snow falls
and it melts later. From March the spring sun melts snow even on frosty days. Each track tile tracks
how fresh it is, how much new snow lies in it and how icy it is; tracks are drawn by
condition, from crisp blue corduroy to worn, snowed-in, icy or bare.

## Money

The club starts with 150 000 kr. Track costs by ground (forest 250 kr a tile, open land 80, rock
600) with a surcharge for slope, so a first 3 km loop costs about 60 000 kr. Income is Vipps
donations (more from happier skiers), memberships, waffles and cabin rooms; the running costs are
diesel (10 kr per tile groomed, 400 kr per km) and the cabins' and stands' bills. More skiers come
from reaching new stations, car parks and houses, and from a longer network; better track makes them
happier and more generous.

### Where skiers come from

- **Houses**: houses within 50 m of each other form one neighbourhood ("boligfeltet ved …"). Every
  house inside the square reaching 300 m (12 tiles) out from a track sends skiers, so a track
  through a village serves more houses than one along its edge.
- **Stations** send a group with each hourly train; **car parks** send a steady stream.
- **Length**: Norwegians travel for long tracks. Visitors by train and car come roughly in step with
  the length of the network they reach (3 km ×1, 10 km ×2.6, 30 km ×6.3); locals ski from the door
  anyway, so length counts less for them.
- With ⛷ Bygg løype selected the map shows, as in the old tycoon games, the square-edged zone
  within 300 m of the network in blue, with a green dot on every house inside it, and every place
  not yet reached as a dot sized by how many skiers it can give, labelled ("222 hus", "≈ 15 en fin
  lørdag"). A planned route shows the zone it adds in yellow, with a yellow dot on each house it
  brings in and the count in the plan ("+252 hus innen 300 m").

### Varingskollen

The alpine slopes and lifts come from OpenStreetMap: the slopes drawn as groomed strips, the lifts
with cable, pylons and stations. Alpine skiers ride up and ski down when the slopes are open
(weekday evenings 17–21 and weekend days 10–16, when there is snow), under floodlights on the lit
slopes after dark. After dark the villages light up too: most houses leave the outside light
on, and street lights line RV4 and the other main roads, and smaller roads where people live.
Clicking a lift (or a lift station with the build tool) shows it. The longest
lift, Olaheisen, can become a chair-lift if the club chips in 400 000 kr: its top station then becomes
a trailhead, and while the lifts run, cross-country skiers ride up and set off from track laid there,
on the high ground where the snow comes first and stays longest.

By day the sun moves along its real path for Hakadal, low in the south in December and higher
into spring, and casts shadows on the map: hills shade the ground behind them, slopes turned
from the sun lie dim, and trees, houses, buildings and lamp posts cast shadows away from it. The
shadows fade out under cloud and at night. They are drawn again, a chunk at a time, as the sun
moves; the game menu can turn them off for a slow machine.

### The Christmas house

A house in Hadelandsveien is a local landmark for its Christmas lights, and Varingen writes about
it every December. In the game its roof, garden, tree and reindeer twinkle after dark from the
start of the season until Tjugendedag (13 January), when the lights come down. Varingen covers
the lighting-up, the slow traffic on RV4 past the house and the dark after Tjugendedag.

### The local group

📱 Gruppa opens "Preppestatus Hakadal og omegn", the local group where skiers and the snowcat
driver post about the tracks. Posts come from what happens in the game. Each comes with a photo taken
on the spot at eye height: a small software renderer builds the view from the height model, forest,
houses, roads and the track itself (corduroy and classic grooves, or ice and new snow), lit for
the time of day, with the street lamps and lit windows after dark. The spruces, skiers, the snowcat and
the train are 3D models; the moose is drawn as an outlined cartoon shape. Good-weather posts are taken facing the sun, to show
off, with rays and a lens flare. Posts can be about:
- the driver out grooming at night;
- a perfect cold, sunny day on fresh track;
- icy or snowed-in track;
- a moose in the track;
- the Christmas house, a queue at the waffle stand, or the chair-lift;
- the odd lost mitten or cat.

Comments and likes follow, and each post nudges the club's reputation a little up or down. At most a
post every few hours, and the same kind of post only every few days.

### Taking pictures

"Gå til" by each machine under Løypemaskiner shows it on the map and opens its card, or shows the
garage when it is at home.

"📹 Direkte fra førerhytta" on a snowcat's card, and "📹 Direkte fra førerhuset" on the train's, is a
live view from the driver's seat while the game carries on: redrawn a few times a second, out of the windscreen or a side window, with the map following
the machine unless "Følg på kartet" is switched off. At 1× the snowcat covers several tiles between
frames, so the live view slows the whole game down: from the snowcat to ten times real time at
first, from the train to real time, when it runs at about 80 km/h and stops at the stations; or
"Sanntid", 10× or 3× sanntid, or back to the game's own speed ("Spillfart"). Picking a speed or closing the view
ends the slow motion. Knips takes a picture from it without stopping the game.

"🕹 Kjør selv" (on the snowcat's card, in its live view, or 🕹 under Løypemaskiner, which also
sends it out of the garage) hands the player the controls. The machine follows the track: ↑
drives, ↓ stops and, when standing, turns it round, and ← → pick the way at the next junction;
the buttons under the view do the same. It grooms what it passes that needs grooming,
the corner tiles of a diagonal step included, and stops at the end of a track. Switching it off
or closing the view hands the machine back to its driver.

Click a skier, a snowcat out on the track or the train for a card about it, and the game pauses
until the card is closed, so the subject stays put: a skier's name, age,
kind of skier, where they came from, how far into the trip they are, their mood and a couple of
made-up facts; the snowcat's night and season so far; the train's passengers and delay. 📷 Ta bilde
opens a live preview, zooms the map in beside it and puts the labels away. Click or drag on the
map where to stand (up to 40 m away; the camera zooms in from further off and tilts to keep the
subject in frame) to photograph the subject. From a skier, "Utsikt herfra" looks wherever you point. The snowcat and
the train are seen from the driver's seat instead: the windscreen or the left or right window, with
the cab round the picture (pillars, wiper and dashboard; in the snowcat the orange bonnet, a thermos,
a "HUSK DIESEL" note and a pennant from 1982). The lens can be taken over by
hand: drag in the preview to turn and tilt, roll the wheel over it (or − / +) to zoom from 1× to
6×, or use the arrow keys; Auto goes back to the automatic framing. Enter takes the picture. It can then be shared in the group, as a post from the club, or downloaded. Trees right by
the camera and in the line of sight are left out, so the subject is never hidden behind a spruce.

The snowcat in a picture is a 3D model (`models/snowcat/snowcat.sculta`): it faces the way the
machine is going, sits tilted on the slope under it, and is shaded by the sun, with its lamps,
beacon and tail lights lit after dark. After changing the model, rebuild
`game/src/snowcat-data.ts` with `SCULTA=/path/to/sculta tools/pack_snowcat.py`.

Skiers in a picture are a 3D model too (`models/skier/skier.sculta`), in classic diagonal stride:
each faces the way they are skiing, at the moment of the stride the map shows, in their own jacket
and hat. The søndagsfamilie carries a backpack and a bobble hat, the mosjonist a beanie, and the
lycraløper a suit in one colour, a headband and sunglasses; after dark they all wear headlamps.
The same model, baked to sprites in the browser, draws the skiers on the map and in the opening,
and the red-bearded skijorer, who skis without poles on a belt behind his dogs.
`tools/pack_skier.py` rebuilds `game/src/skier-data.ts`.

His huskies, Manu and Nanook, are the procedural sled dog from the mushing simulator
(`web/src/dog.ts` there), baked through one stride of a lope at lower detail: they pull him in
pictures taken near him, on the map and in the opening. With that project checked out next to this
one, or at `MUSHING=/path/to/mushing-simulator`, `tools/pack_dogs.mjs` rebuilds
`game/src/dog-data.ts`.

The spruces in a picture are a 3D model as well (`models/spruce/spruce.sculta`): four drooping
skirts of branches with snow on their shoulders, lit on the side facing the sun. Each tree is turned,
slimmed and tinted by its own seed, and trees far off are drawn from a plainer version of the
model with fewer branches. `tools/pack_spruce.py` rebuilds `game/src/spruce-data.ts`.

The train in a picture is a 3D model too (`models/train/`): a red, articulated five-carriage
regional train in the style of the low-floor trains on the line, with a swept nose, a dark windscreen
wrapping round the cab and a yellow patch on the front. Neighbouring carriages share the bogie under
the joint between them, and the middle one carries the pantograph. In a picture the carriages
hang along the line the train on the map follows, each leaning with the rails from one end to the
other. After dark the windows are lit, the head lamps shine at the front and the tail lamps at the
back. On the map the same carriages are baked into sprites seen from the map's angle, a little
longer than life and much stouter, with the roof painted red, so the train stands out along the
line. `tools/pack_train.py` rebuilds `game/src/train-data.ts` from what every carriage has
(`train.sculta`) and what the end ones (`cab.sculta`) and the middle ones (`plain.sculta`,
`middle.sculta`) add.

### Seasons

From 1 March, the season ends on the first night when hardly any track has snow left to ski on,
and on 31 May at the latest. A valley-floor network usually closes in early April; track on high
ground, or a snowy winter, can last into May. Varingen then prints a season edition: the winter in
numbers, the best and worst front pages, and a goodbye to the snow. "Sesongen i bilder" follows:
the network on the map, with the season's most liked photos from the local group pinned next to
the spots where they were taken. Next comes the club's annual
meeting, with the year's report, the accounts, a vote on letting the board off the hook (easy
after a good winter, a long debate after a poor one), a prize and any other business.

Summer is a summary. Some members renew, depending on how happy skiers were over the winter, and
the grassroots share comes in. Then the club pays for snowcat service, insurance and clearing
the tracks, at half price if the dugnad turns up. The next winter starts on 1 December with
the network, snowcats, waffle stands, cabins and chair-lift carried over. It brings new weather,
milder or colder than normal, its own calendar of weekdays, winter break and Easter, and an
empty account.

### Grooming and the tiller

The snowcat grooms at about 8 km/h, and grooms whatever needs it within its shift. Icy track is milled
with the tiller (fres), which needs at least 20 cm of snow. It works best from −2 to −12 °C; in a
thaw it makes slush that freezes back to ice, and in hard frost below −15 °C the crystals stay loose.
Freshly groomed snow needs about three cold hours to set; skied before that, it wears much faster,
so grooming at night pays.

📒 Regnskap (click the cash in the top bar, press `K`, or from 💾 Spill) shows income and costs
for today, the last seven days and the season, with what was spent on building. On a phone the
track plan says whether the new track reaches a new place and what it adds to each night's diesel.

## Waffles

Each garage can get a waffle stand, bought and upgraded from the 🧇 button in the snowcat
panel: from a thermos and a waffle iron on a camping table (volunteers, weekends only) via a
booth and a kiosk with benches to the Vaffel-O-Matic 3000, which never runs out, stays open
late, pays an electricity bill every day and now and then jams. Upgrading costs the
difference. Skiers passing close to an open stand may stop for one, more often when it is
cold, up to what the stand can make in a day; each stand also draws a few more skiers to the
area. Sales show in the day's summary and in Varingen.

From the booth up, each stand can sign an agreement with Nittedal Skytterlag (15 000 kr):
their waffle experts staff it every Saturday and Sunday, making half as many waffles again,
drawing more people to stop and charging 5 kr more for them. In season runs it pays for
itself in about seven weeks at a booth and three and a half at a kiosk.

## Cabins

Cabins give skiers somewhere to go. Existing serviced cabins and cafés from OSM (Gørjahytta,
Varingstua, Cafe Snøtunet and others, marked ☕ on the map) are claimed by bringing the track
within two tiles; they then sell waffles for the club. New ones are chosen in the build menu
and placed beside the track with a click (keys `5` and `6`): a dugnadskoie (30 000 kr, volunteers selling waffles at weekends) or a staffed
cabin (450 000 kr, open daily with food, waffles and ten rooms let for the night, which fill
with the club's reputation, at weekends and in the holidays, against 2 500 kr a day in wages).
Skiers who have not yet visited a cabin lean towards it while it is within reach of their
trip, and a trip that reaches one counts for more. Nittedal Skytterlag's waffle experts can
be hired at any cabin. In season runs a dugnadskoie pays for itself in about seven weeks and
a staffed cabin in about twelve. Plain cabins in OSM (⌂) are landmarks only.

## Varingen

The local paper comes out every Thursday morning (`V`). Its front page is the week's biggest
story, picked from what the player did: snowcats holding up Rv. 4, a føremelding that promised
more than the tracks delivered, snow left ungroomed, ice and bare ground, record weeks, happy
skiers, new track, moose in the tracks, an empty till. Good press nudges reputation up and
brings more skiers for the next four days; bad press does the opposite. Below the fold: short
news, a snow-depth comparison with Rotnes, the "Sør i bygda" column, Gjøvikbanen, a
reader's letter and "Varingen spør": how happy families, fitness skiers and racers have been
since the last edition, each with a quote naming what bothered them most (worn or snowed-in
track, road crossings, too short a network, round and round the same loop). A new edition opens on screen by itself, as does each morning's føremelding; a box at
the bottom of each turns that off, and they then announce themselves instead (Varingen with a
"Les avisa" button, a dot on the button and a 🗞 badge on the tab for the hidden tool bar).
On a phone 🗞 and 📰 sit right after the tool button, and only one of them is open at a time.

## Saving

The game saves in the browser (localStorage); nothing leaves the player's machine. It
autosaves every game midnight and whenever the tab is closed or hidden, and continues from
the autosave next time the page opens. The 💾 Spill menu (`M`) has three save slots, export
to and import from a JSON file, and a new game.

Saves refer to tiles by their position on the global grid, never by array index. A save
records the map's name and content fingerprint; loading it into a regenerated or extended
version of the same map lays the track back by grid position, drops tiles that no longer fit
(off the map, under a new building, across a railway with no way under) and adjusts
crossings to what is there now, then says what changed. Saves from another map, from a newer
format or with another grid size are refused. Skiers out on a trip, moose and the train are
not saved.

Append `?debug` to the URL to expose the game state as `window.loype` for poking at
from the browser console or a test script. `loype.fastForward(hours)` runs the game ahead as fast as it computes (a
season takes a few seconds), with nothing drawn on the way, and `loype.history()` gives one
row per finished day, and `loype.crowd.verdicts` what went into each recent skier's verdict (skiers, satisfaction, donations, memberships, waffles, diesel,
electricity, cash, reputation) for balancing runs.

## Generating a map

```sh
python3 -m venv .venv
.venv/bin/pip install -r tools/mapgen/requirements.txt
.venv/bin/python tools/mapgen/mapgen.py hakadal
.venv/bin/python tools/mapgen/mapgen.py --center 61.115,10.466 --size 8 --name lillehammer --title Lillehammer
```

The first form makes a region listed in `REGIONS`. The second makes any square in Norway (the
elevation comes from Kartverket) by its centre in degrees and its width in kilometres, from 2 to 15.
The game plays a map at `?map=<name>`, and Hakadal when none is given. Each map keeps its own save
slots.

### The region file

`<name>.json` is generated and never edited by hand: regenerating it replaces it. What a person
decides about a map goes in `<name>.region.json` beside it. The map tool writes a starter one for a
new map and never overwrites one that exists. Every field is optional:

```json
{
  "title": "Hakadal",
  "start": { "place": "Hakadal", "kind": "station" },
  "names": {
    "newspaper": "Varingen",
    "group": "Preppestatus Hakadal og omegn",
    "unofficialGroup": "Skiføre i Hakadal (uoffisiell)",
    "railway": "Gjøvikbanen",
    "trainEnds": ["Gjøvik", "Oslo S"],
    "skiArea": "Varingskollen",
    "waffleClub": "Nittedal Skytterlag",
    "at": "i Hakadal",
    "locals": "hakadølene",
    "neighbourhoods": ["Hakadals verk", "Ekra", "Skansen", "Sagstua", "Mork"],
    "lowland": { "name": "Rotnes", "heading": "Sør i bygda", "places": ["Rotnes", "Hagan", "Slattum"] },
    "mainRoad": "Rv. 4",
    "shop": "7-Eleven i Hakadal"
  },
  "climate": { "valley": 200, "high": 500 },
  "christmasHouse": { "lat": 60.097103, "lon": 10.867278, "street": "Hadelandsveien" },
  "texts": {
    "groupPosts": ["Hvem eier den blå Volvoen som står på tvers på P Hakadal?"],
    "letters": [{ "from": "Pensjonist, {sted}", "text": "Før i tida tråkket vi sporene selv." }],
    "lowlandNews": ["Slattum melder om tre centimeter snø. To av dem var på en bil fra {title}."]
  },
  "places": {
    "rename": { "Name on the map": "Better name" },
    "hide": ["A place that should not show"],
    "add": [{ "kind": "parking", "name": "Skistua", "lat": 60.1, "lon": 10.8 }]
  }
}
```

- `start` and `christmasHouse` are either a named place on the map (with `kind` when several share
  the name: station, parking, place, peak, cafe or cabin) or a point in degrees, as copied from any
  web map. Without `start` the game starts at the station named like the title, else the station,
  parking or named place nearest the middle of the map.
- `names` go into the texts: the paper, the group in the feed, the railway, the ski area with its
  chairlift and the shooting club that runs the waffle stand. `at` is how "in" the place is said
  ("i Hakadal", "på Lillehammer"), `locals` its people, `neighbourhoods` where the people quoted and
  the letter writers live, `mainRoad` the big road the track crosses, and `shop` where skiers buy
  buns. Left out, they are made from the title and the map: "Preppestatus Lillehammer", "Lillehammer
  Skytterlag", "i Lillehammer", "Lokalavisa", "jernbanen", "alpinbakken", "butikken", the named places
  nearest the start, and the busiest named road. Use invented names for organisations, as Hakadal does.
- `lowland` is a neighbour further down, where the snow never lies as long, for the paper to tease:
  it gets a column under `heading` and a line in the snow measurement, and its people come up to ski.
  Without it there is no such column.
- `texts` are local jokes added to the game's own: off-topic posts in the group, readers' letters and
  the lowland column. They may use `{title}`, `{at}`, `{locals}`, `{sted}` (one of the
  neighbourhoods), `{lavland}`, `{vei}` (the main road) and `{avis}` (the paper).
- `climate` is the valley floor the weather is for, and a height where the snow lies longer, in
  metres. Without it the valley is the height of the start point, and the high snow 300 m above.
- Without `christmasHouse` there is no Christmas house, and no stories about it.
- `places` corrects the places from OpenStreetMap, applied when the game loads, so they survive
  regenerating the map.

Every map is cut from one global grid of 25 m tiles in EPSG:25833 (UTM 33N): grid tile
(col, row) covers easting `col·25 … +25` and northing `row·25 … +25`. Regions are defined in
`REGIONS` in `tools/mapgen/mapgen.py` by the grid column and row of their south-west corner
and their size in tiles, so every map lines up with every other. Saved games will refer to
tiles by grid position, which lets a map be extended, regenerated with fresher data or joined
by neighbouring maps without breaking them. The tile size is fixed for good: changing it would
break every saved game.

Downloads are cached in `tools/mapgen/cache/`, keyed by region and extent; delete a region's
files there to fetch fresh data. The public Overpass servers are often busy, so the tool
retries across mirrors with backoff.

Output per region: `<name>.json` (terrain grid, feature flags, elevation, points of
interest, vector lines for drawing, the region's place on the global grid, and a `version`
fingerprint of its content) and `<name>-preview.png`.

Terrain ids and flag bits are shared between `mapgen.py` and `game/src/terrain.ts`. Level
crossings (flag bit 10) are found where a road or path meets the railway in OSM with neither
on a bridge or in a tunnel.

Buildings of 400 m² or more (schools, barns, blocks of flats, warehouses) are kept as footprints
in `buildings`, with their OSM building type, a flat or ridged roof and the floors where OSM
gives them; a barn's footprint is squared off to a rectangle for its roof. Their tiles still carry
the building flag for the game's rules, and those with no small house on them also bit 11, so the
map and the photos draw the one large building there instead of a small house on every tile.

Forest roads are OSM `highway=track`, and `unclassified` or `service` roads with
`access`/`motor_vehicle` set to private, forestry, agricultural or no. Which of them the
landowner ploughs each winter is in `tools/mapgen/ploughed.json`, as OSM way ids per winter,
read off the published brøytekart by fitting its red lines onto the OSM roads. The map carries
those roads' tiles per winter in `ploughing`, and the game ploughs them when it loads a season.

## Phones and tablets

The game was made for mouse and keyboard first but plays on a touchscreen too. The first time
it opens on a touch-only device (coarse pointer and no fine one) a short box explains tapping
and the build plan, one finger to pan and two to zoom, and the tool button and undo.

On a narrow window or a touch-only device the layout turns compact: a one-line status bar on
top, the tools as a single scrolling row of icons at the bottom (with zoom and forecast
buttons) that ▾ tucks away together with the snowcat panel and 🛠 brings back, panels across
the full width, and tile info on tap instead of hover, fading after a few seconds.

Touch gestures: with the build tool a tap (or a long press) plans the cheapest route of track
from the red flag (the track crew: at the garage at first, then wherever the last track
ended) to the tapped spot, up to 30 tiles. The plan shows on the map — green for new track,
yellow where it crosses a road or the railway, a red cross where it has to stop — with the
number of tiles, the price and each crossing named, and is only laid on the green button
("Avbryt" drops it); crossing dialogs come up on the way and building carries on after each; tapping existing track moves the flag there to branch off, and ↶ (or
Ctrl/Cmd+Z) takes back the last stroke and its cost. A finger that moves before lifting
pans the map instead, in every tool, so track is only ever laid through a confirmed plan; a
tap with 👀 only shows the tile without moving the flag. On compact screens the tools sit behind one button showing the current
tool (⛷▴); tapping it opens a menu with them by name. On a touch-only device 👀 is left out
and building is the resting tool, since one finger already pans and a tap shows the tile's
info along with the plan. Two fingers pan and pinch-zoom in any
tool. The zoom is free while pinching and settles on the nearest zoom step when the fingers
lift. If the first finger has laid a tile or two before the second lands, that stroke is
undone and refunded.

## Deploying

The game is published at https://torstei.github.io/loype-tycoon/. Changes reach `main` through
pull requests; each pull request is built by `.github/workflows/pages.yml`, and every push to
`main` builds and deploys the site with GitHub Pages. A deploy replaces every file, so a browser still holding the
previous version can ask for pieces that are gone; the page then reloads once by itself, and
if that does not help it shows a message with a reload button instead of a bare error.

## Data

- Map data © OpenStreetMap contributors, ODbL.
- Elevation: Kartverket DTM (NHM), CC BY 4.0, via `wcs.geonorge.no`.
