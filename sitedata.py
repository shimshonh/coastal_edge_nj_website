"""All content for the Coastal Edge site lives here. Edit, then run: python3 build.py

PRICING RULE: only put a price in PUBLIC_PRICES when the unit is publicly listed
(MLS / Zillow). Every other available unit shows "Request pricing". Internal
prices must never be added to this file, because everything here ships to the browser.
"""

SITE = {
    "name": "Coastal Edge",
    "domain": "https://www.coastaledgenj.com",
    "tagline": "New condominiums one block from the beach",
    "phone_display": "732-330-6651",
    "phone_tel": "+17323306651",
    "email": "info@coastaledgenj.com",
    "street": "401 Boulevard",
    "city": "Seaside Heights",
    "state": "NJ",
    "zip": "08751",
    "sponsor": "401 Boulevard Urban Renewal LLC",
    "sponsor_address": "495 Route 70 #1085, Brick, NJ 08723",
    # 3D tour hidden 12/29/2026 (Shimshon: it does not match the finished building). To bring it back:
    # "tour_3d": "https://kuula.co/share/hfWdk/collection/7bf7K",
    "tour_3d": "",
    "maps_url": "https://www.google.com/maps/search/?api=1&query=401+Boulevard+Seaside+Heights+NJ+08751",
    "facebook": "https://www.facebook.com/profile.php?id=61564828343410",
    "instagram": "https://www.instagram.com/coastaledgenj/",
    "tiktok": "https://www.tiktok.com/@coastaledgenj",
    "gtm_id": "GTM-W3TSTBMQ",
    # Shimshon's own Google Analytics 4 property "Coastal Edge" (442408845). The GTM container above is not his.
    "ga4_id": "G-77G42S7S5P",
    # Owner login for residents: Townsmen's pay online page, which links to their AppFolio owner login.
    "owner_portal": "https://townsmen.co/payonline/",
    "manager": "Townsmen Properties",
    "manager_phone": "732-988-0048",
    "manager_tel": "+17329880048",
    "manager_email": "general@townsmen.co",
    "updated": "December 27, 2026",
}

EXPOSURE = {
    "NW": "Northwest corner", "N": "North", "NE": "Northeast corner, ocean side",
    "E": "East, ocean side", "SE": "Southeast corner, ocean side",
    "SW": "Southwest corner", "W": "West, bay side",
}

# number, bedrooms label, beds, den, baths, interior sf, deck sf, exposure, short note
_PLANS = [
    (1, 3, False, 2.5, 1397, 125, "NW", "Corner home with a long kitchen island and a walk in closet off the entry hall."),
    (2, 2, True, 2, 1460, 135, "N", "Two bedrooms plus a den, with a wide living and dining room that opens to the deck."),
    (3, 3, False, 2.5, 1469, 346, "NE", "Corner home with the largest deck in the building, wrapping two sides of the living room."),
    (4, 3, False, 2.5, 1383, 217, "E", "Ocean side home with a deep deck off the living room and a separate laundry room."),
    (5, 3, False, 2.5, 1383, 217, "E", "Ocean side home with a deep deck off the living room and a separate laundry room."),
    (6, 2, True, 2, 1371, 148, "E", "Two bedrooms plus a den on the ocean side, with the kitchen island facing the living room."),
    (7, 3, False, 2.5, 1344, 252, "SE", "Corner home on the ocean side with a large deck and windows on two sides."),
    (8, 3, False, 2.5, 1396, 120, "SW", "Corner home with windows on two sides and an open kitchen, dining and living room."),
    (9, 3, False, 2, 1303, 138, "W", "Bay side home on the fourth and fifth floors with an efficient three bedroom layout."),
    (10, 3, False, 2.5, 1580, 69, "W", "The largest interior in the building, on the fourth and fifth floors, bay side."),
]

PLANS = []
for n, beds, den, baths, sf, deck, exp, note in _PLANS:
    PLANS.append({
        "n": n, "slug": f"plan-{n}", "name": f"Plan {n:02d}",
        "beds": beds, "den": den, "baths": baths,
        "beds_label": f"{beds} Bedroom" + (" + Den" if den else ""),
        "beds_short": f"{beds} BR" + (" + Den" if den else ""),
        "baths_label": (f"{baths:g} Bath" if baths == 1 else f"{baths:g} Baths"),
        "group": "2den" if den else "3",
        "sf": sf, "deck": deck, "total": sf + deck,
        "exposure": exp, "exposure_label": EXPOSURE[exp], "note": note,
        "floors": "Floors 4 and 5" if n >= 9 else "Floors 2 to 5",
    })

# Status per unit, from the "Pricing and Sales" sheet (tab PRICING 11-10-26, checked 12/27/2026).
# A = available, U = under contract, S = sold.
_STATUS = {
    2: "AASSSSAS",
    3: "AAUAASSA",
    4: "ASSAAASAAA",
    5: "AAAUSASSSA",
}

# Only units that are publicly listed AND available. Source: MLS, checked 11/16/2026; 502 listed 11/21/2026 (MLS 22636606).
# 504 went under contract in November 2026, so its price is off. Each listed unit also gets its own page (/residences/<num>/).
PUBLIC_PRICES = {207: 899000, 405: 789000, 502: 768900}
UNIT_NOTES = {504: "Top floor"}

# Tags on the unit list. Use them only for real, recent events and clear them after a month or so.
# "new" = Just listed (must be available). "sold" = Recently sold (must be sold).
# 405 relisted 11/13/2026. 502 listed 11/21/2026. 504 listed on the MLS in November 2026. 505 closed 11/6/2026.
# Cleared 12/27/2026: all were more than a month old.
UNIT_TAGS = {}
TAG_LABEL = {"new": "Just listed", "sold": "Recently sold"}

STATUS_LABEL = {"A": "Available", "U": "Under contract", "S": "Sold"}
UNITS = []
for floor, row in _STATUS.items():
    for i, s in enumerate(row, 1):
        num = floor * 100 + i
        p = PLANS[i - 1]
        UNITS.append({
            "num": num, "floor": floor, "plan": p, "status": s,
            "status_label": STATUS_LABEL[s],
            "price": PUBLIC_PRICES.get(num) if s == "A" else None,
            "note": UNIT_NOTES.get(num, "") or ("Top floor" if floor == 5 else ""),
            "tag": "", "tag_label": "",
        })
        t = UNIT_TAGS.get(num)
        if (t == "new" and s == "A") or (t == "sold" and s == "S"):
            UNITS[-1].update(tag=t, tag_label=TAG_LABEL[t])

AMENITIES = [
    {"title": "Heated indoor pool and sauna", "text": "Swim all year, whatever the weather is doing outside.", "img": "render-pool", "render": True},
    {"title": "Lobby", "text": "A finished, furnished lobby by HH Designers greets you and your guests.", "img": "lobby", "render": False},
    {"title": "Recreation room", "text": "Billiards, games and room to get together with neighbors and family.", "img": "render-rec", "render": True},
    {"title": "Business center", "text": "A conference room and a quiet place to work when the beach can wait.", "img": "render-conference", "render": True},
]
AMENITY_LIST = [
    "Heated indoor pool", "Sauna", "Rooftop observation deck", "Fitness center",
    "Recreation room", "Business center with conference room", "Pet wash station",
    "Furnished lobby", "Elevator", "Assigned covered garage parking",
    "EV charging compatible parking", "Private deck with every residence",
]
FINISHES = [
    "Interiors by HH Designers", "Open kitchens with a waterfall island", "Stainless steel appliances and gas range",
    "Sliding glass doors to a private deck", "Laundry in every residence", "Primary suite with private bath",
    "Smart lock entry", "10 year new home warranty",
]

NEARBY = [
    ("Seaside Heights beach", "One block east"),
    ("Seaside Heights Boardwalk", "One block east"),
    ("Casino Pier and Breakwater Beach", "On the boardwalk"),
    ("Barnegat Bay", "A few blocks west"),
    ("Klee's Bar and Grill", "On the Boulevard"),
    ("The Sawmill", "On the boardwalk in Seaside Park"),
    ("Beachcomber Bar and Grill", "On the boardwalk"),
    ("Hooks Bar and Grill", "In town"),
    ("Community center and boat rentals", "Bay side"),
]
DRIVES = [("Trenton", "49 miles"), ("Atlantic City", "61 miles"), ("Philadelphia", "65 miles"),
          ("New York City", "83 miles"), ("Newark Airport (EWR)", "70 miles"), ("Philadelphia Airport (PHL)", "74 miles")]

FAQ = [
    ("Where is Coastal Edge?",
     "Coastal Edge is at 401 Boulevard in Seaside Heights, New Jersey, one block from the beach and the boardwalk and a few blocks from Barnegat Bay."),
    ("Is the building finished?",
     "Yes. Construction is complete and residences are ready for move in. You can tour finished homes and the common areas."),
    ("What sizes are the residences?",
     "There are 36 residences on floors two through five. Layouts are two bedrooms plus a den or three bedrooms, from about 1,303 to 1,580 square feet inside, and every home has a private deck from about 69 to 346 square feet."),
    ("Which residences are available and what do they cost?",
     "The availability page shows the status of every residence. Prices are shown for the homes that are currently listed. For the others, send a request and the sales team will reply with current pricing."),
    ("What amenities does the building have?",
     "A heated indoor pool and sauna, a rooftop observation deck, a fitness center, a recreation room, a business center with a conference room, a pet wash station, a furnished lobby and an elevator."),
    ("Is parking included?",
     "Each residence comes with assigned covered parking in the building garage. The garage is compatible with electric vehicle charging. Ask the sales team about the space that goes with a specific residence."),
    ("What are the monthly association fees?",
     "Fees depend on the residence and are roughly $700 a month for the homes currently listed. The sales team can give you the exact figure and what it covers."),
    ("Is there a property tax program?",
     "The building is part of a long term tax abatement agreement with the Borough of Seaside Heights. Ask the sales team for the current figures for the residence you are looking at."),
    ("Is there a warranty?",
     "Yes. Residences are sold with a 10 year new home warranty."),
    ("Can I rent out my residence?",
     "Rentals are governed by the condominium association's rules and by Borough of Seaside Heights requirements. The sales team can send you the current rental policy."),
    ("Are pets allowed?",
     "The building has a pet wash station. Pet rules are set by the condominium association, so ask the sales team for the current policy."),
    ("Can I tour the building?",
     "Yes. Use the schedule a tour form or call 732-330-6651 and the sales team will confirm a time."),
    ("I am working with a real estate agent. Is that okay?",
     "Yes. Buyers working with an agent are welcome. Have your agent contact the sales team to set up a showing."),
]

GALLERY = [
    # file, alt, category, tag
    ("front-wide", "Coastal Edge at dusk on the Boulevard, with Barnegat Bay behind", "Building", "Virtual twilight"),
    ("hero-corner", "Coastal Edge entrance and signage at the corner of the Boulevard in Seaside Heights", "Building", ""),
    ("kitchen", "Kitchen with waterfall island, gas range and stainless steel appliances", "Interiors", ""),
    ("real-living", "Staged living room and kitchen with sliding doors to the deck", "Interiors", ""),
    ("aerial-beach", "Aerial view from the ocean over the beach and boardwalk toward Coastal Edge and the bay", "Location", ""),
    ("lobby", "Furnished lobby at Coastal Edge", "Interiors", ""),
    ("real-bedroom", "Staged primary bedroom with a window over the town", "Interiors", ""),
    ("kitchen-2", "Kitchen with gas range, tile backsplash and stainless steel appliances", "Interiors", ""),
    ("real-living-2", "Staged living room open to the kitchen and island", "Interiors", ""),
    ("real-bedroom-2", "Staged bedroom with a view of the neighborhood", "Interiors", ""),
    ("front-bay", "Coastal Edge from above with the town and Barnegat Bay behind", "Building", ""),
    ("render-pool", "Rendering of the heated indoor pool", "Amenities", "Rendering"),
    ("corner-street", "Coastal Edge from above at the corner of the Boulevard", "Building", ""),
    ("render-rec", "Rendering of the recreation room", "Amenities", "Rendering"),
    ("aerial-town", "Aerial view of the beach, boardwalk and town", "Location", ""),
    ("render-conference", "Rendering of the conference room", "Amenities", "Rendering"),
]

# Guide pages for people searching about the town and the building. Linked from the footer, not the menu.
# Keep them factual: nothing here may promise rental income, prices or rules that are not in the association documents.
GUIDES = [
    {
        "slug": "living-in-seaside-heights", "nav": "Living in Seaside Heights",
        "title": "Living in Seaside Heights, NJ | A Guide from Coastal Edge",
        "desc": "What it is like to live in Seaside Heights, New Jersey: the beach and the bay, getting here, the seasons, and what owning at Coastal Edge includes.",
        "eyebrow": "Guide", "h1": "Living in Seaside Heights",
        "intro": "Seaside Heights is a small beach town on the barrier island in Ocean County, New Jersey, with the Atlantic Ocean on one side and Barnegat Bay on the other. Coastal Edge sits at 401 Boulevard, one block from the beach and the boardwalk.",
        "img": "aerial-town", "img_alt": "The beach, boardwalk and town of Seaside Heights from above",
        "sections": [
            ("Beach on one side, bay on the other", [
                "The town is only a few blocks wide. Walk east from Coastal Edge and you reach the sand and the boardwalk in about a block. Walk west and you reach Barnegat Bay, where people go for sunsets, boating, kayaking and crabbing.",
                "The Boulevard runs the length of town with restaurants, coffee and shops, so most errands can be done on foot.",
            ]),
            ("Getting here", [
                "Most people come in on Route 37 from Toms River, over the bridge to the island. The Garden State Parkway connects at exit 82. By car Coastal Edge is about 49 miles from Trenton, 65 miles from Philadelphia and 83 miles from New York City.",
            ]),
            ("Summer and the rest of the year", [
                "Summer is the busy season, with the boardwalk, rides and beach in full swing. After Labor Day the town gets much quieter, and many owners like it best in the spring and fall. The heated indoor pool at Coastal Edge means you can swim all year.",
            ]),
            ("What owning at Coastal Edge includes", [
                "Every residence has a private deck, laundry inside the home and assigned covered parking in the building garage, which is compatible with electric vehicle charging. The building has an elevator, a heated indoor pool and sauna, a rooftop observation deck, a fitness center, a recreation room, a business center and a pet wash station.",
                "Construction is complete, and homes are sold with a 10 year new home warranty. The building is part of a long term tax abatement agreement with the Borough of Seaside Heights, and association fees are roughly $700 a month for the homes currently listed. The sales team can give you the exact figures for any residence.",
            ]),
        ],
        "links": [("See available residences", "/availability/"), ("The neighborhood", "/neighborhood/"), ("Amenities", "/amenities/")],
    },
    {
        "slug": "short-term-rentals", "nav": "Short term rentals",
        "title": "Short Term Rental Rules at Coastal Edge, Seaside Heights NJ",
        "desc": "A plain summary of the short term rental rules at Coastal Edge condos in Seaside Heights: minimum stay, guest age, registration and house rules.",
        "eyebrow": "Guide", "h1": "Short term rentals at Coastal Edge",
        "intro": "Owners at Coastal Edge may rent their homes, including short term rentals, as long as they follow the condominium association's rules and the Borough of Seaside Heights requirements. Here is a plain summary of the main points.",
        "img": "front-wide", "img_alt": "Coastal Edge at dusk on the Boulevard",
        "sections": [
            ("The main rules", [
                "Each rental must be at least three nights, or longer if the Borough requires it.",
                "The person renting must be at least 25 years old.",
                "No animals are allowed with rentals of less than a year.",
                "The association's board may ask an owner for proof of insurance and a bond.",
            ]),
            ("Registering each booking", [
                "Owners register each booking with the building's management at least 24 hours before the guests arrive, and check their guests' ID. Owners get separate renter fobs for guests, so they never hand out their own.",
            ]),
            ("House rules for guests", [
                "Quiet hours are 10 PM to 8 AM. Guests may not bring outside visitors into the building. Smoking and vaping are not allowed for short term rentals, and rugs are required in rented homes to keep noise down for neighbors.",
            ]),
            ("Borough of Seaside Heights", [
                "The Borough has its own registration and inspection rules for rentals. Check with the Borough before you list a home.",
            ]),
            ("Please note", [
                "This page is a summary, not legal advice. The association's documents and its current rental policy control, and rules can change. Ask the sales team for the current policy before you buy.",
            ]),
        ],
        "links": [("Questions and answers", "/faq/"), ("Ask the sales team", "/contact/")],
    },
    {
        "slug": "beach-and-boardwalk", "nav": "Beach and boardwalk",
        "title": "Seaside Heights Beach and Boardwalk | Coastal Edge Guide",
        "desc": "The Seaside Heights beach and boardwalk, one block from Coastal Edge: Casino Pier, Breakwater Beach, places to eat, and the bay side of town.",
        "eyebrow": "Guide", "h1": "The Seaside Heights beach and boardwalk",
        "intro": "The beach and the boardwalk are one block east of Coastal Edge. Here is what is there and what is close by.",
        "img": "aerial-beach", "img_alt": "Aerial view over the beach and boardwalk toward Coastal Edge",
        "sections": [
            ("The beach", [
                "The Seaside Heights beach runs the length of town, so the sand is a short walk from the lobby. In summer the Borough sells daily and season beach badges, and lifeguards are on duty.",
            ]),
            ("The boardwalk", [
                "The boardwalk is lined with places to eat, arcades and shops. Casino Pier has rides over the ocean, and Breakwater Beach is the water park on the boardwalk.",
                "Places to eat nearby include the Beachcomber Bar and Grill on the boardwalk, The Sawmill in Seaside Park, and Klee's Bar and Grill on the Boulevard.",
            ]),
            ("The bay side", [
                "A few blocks west, Barnegat Bay is calmer water for boating, kayaking and crabbing, with boat rentals and the community center on the bay side of town.",
            ]),
        ],
        "links": [("The neighborhood", "/neighborhood/"), ("Living in Seaside Heights", "/guides/living-in-seaside-heights/"), ("Gallery", "/gallery/")],
    },
]

# News posts. Newest first. Each monthly update email links to one of these.
# Keep them short and factual: no internal prices, no promises of rental income.
NEWS = [
    {
        "slug": "building-complete-what-is-left", "date": "2026-12-31", "date_label": "December 31, 2026",
        "title": "Coastal Edge Is Finished: What Is Left | Coastal Edge News",
        "desc": "Construction at Coastal Edge in Seaside Heights is complete. See the finished building, what is still available and how to book a tour.",
        "h1": "The building is finished. Here is what is left.",
        "intro": "If you asked about Coastal Edge while it was still a construction site, a lot has changed. The building is done, owners have moved in, and the homes are ready to see in person.",
        "img": "front-wide", "img_alt": "The finished Coastal Edge building at 401 Boulevard, Seaside Heights",
        "sections": [
            ("Done and ready to move in", [
                "Construction is complete at 401 Boulevard, one block from the beach and the boardwalk. The heated indoor pool, fitness center, rooftop deck and covered parking garage are all open.",
                "Every home has a private deck and laundry inside the home, and comes with a 10 year new home warranty.",
            ]),
            ("What is still available", [
                "Almost 50% of our homes are sold or under contract. Two bedroom plus den and three bedroom homes are still available on several floors. Some are listed publicly with prices on our availability page. For the rest, ask and we will send you the numbers.",
            ]),
            ("See it in person", [
                "Photos only go so far. Most people decide after they walk through the model and stand on a deck. Tours are by appointment, seven days a week.",
            ]),
        ],
        "links": [("See what is available", "/availability/"), ("Photo gallery", "/gallery/")],
    },
]

NAV = [
    ("Availability", "/availability/"),
    ("Floor Plans", "/floor-plans/"),
    ("Amenities", "/amenities/"),
    ("Gallery", "/gallery/"),
    ("Neighborhood", "/neighborhood/"),
    ("FAQ", "/faq/"),
]
