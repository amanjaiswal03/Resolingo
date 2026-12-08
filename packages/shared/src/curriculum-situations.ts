import type { CurriculumSlot } from "./curriculum-source.js";

/**
 * Situations for one curriculum goal. The first is the goal's own scene, used for the first
 * lesson. The rest change the place, the person, and the things involved while keeping the
 * same communicative task and grammar, so a goal can be practised many times without repeats.
 * They are language-independent: the generator places them where the target language is spoken.
 */
export type CurriculumSituation = {
  id: string;
  /** Where it happens and who the learner talks to. */
  scene: string;
  /** Things, people, and details the lesson should use. */
  details: string;
};

const s = (id: string, scene: string, details: string): CurriculumSituation => ({ id, scene, details });

export const curriculumSituations: Record<CurriculumSlot, readonly CurriculumSituation[]> = {
  "a1-introduce": [
    s("class", "Meet a classmate before your first language class.", "home countries and cities"),
    s("party", "Meet another guest at a friend's birthday party.", "where each of you comes from and which city you live in now"),
    s("hostel", "Meet a traveller in a hostel kitchen.", "countries, a home town, and where each is travelling next"),
    s("work", "Meet a new colleague on their first morning at work.", "home countries and the team you work in"),
    s("sports", "Meet someone at a sports club or gym class.", "where you are from and the neighbourhood you live in"),
    s("neighbour", "Meet a new neighbour in the stairwell.", "where you come from and which flat you live in"),
  ],
  "a1-price": [
    s("bakery", "At a bakery, ask what a loaf of bread costs.", "bread, rolls, and a price"),
    s("market", "At a fruit and vegetable market stall.", "apples, tomatoes, a kilo, and a price"),
    s("kiosk", "At a kiosk at the station.", "a newspaper, a bottle of water, and a price"),
    s("bookshop", "In a small bookshop.", "a book, a postcard, and a price"),
    s("clothes", "At a clothing stall at a weekend market.", "a scarf, a hat, and a price"),
    s("pharmacy", "At a pharmacy counter.", "plasters, a toothbrush, and a price"),
  ],
  "a1-order": [
    s("cafe", "At a café counter, order one drink.", "tea, coffee, and a size"),
    s("juice", "At a juice bar.", "an orange juice, a smoothie, and ice"),
    s("snack", "At a snack stand in a park.", "a sandwich, a pastry, and a drink"),
    s("train", "At the drinks trolley on a train.", "water, coffee, and milk"),
    s("restaurant", "At a small restaurant, ordering from a waiter.", "a soup, a salad, and a drink"),
    s("cinema", "At a cinema snack counter.", "popcorn, a soft drink, and a size"),
  ],
  "a1-travel": [
    s("train", "At a station, ask what time your train leaves.", "a train, a platform, and a departure time"),
    s("bus", "At a bus stop, ask another passenger.", "a bus number and a departure time"),
    s("ferry", "At a ferry ticket office by the harbour.", "a ferry, an island, and a departure time"),
    s("airport", "At an airport information desk.", "a shuttle bus, a terminal, and a time"),
    s("museum", "At a museum entrance.", "opening and closing times and a guided tour"),
    s("tram", "At a tram stop, ask someone waiting.", "a tram line, the city centre, and a time"),
  ],
  "a1-recent": [
    s("friend", "A friend asks about yesterday.", "one familiar activity such as work or study"),
    s("colleague", "A colleague asks on Monday morning what you did at the weekend.", "cooking, shopping, or visiting family"),
    s("parent", "A family member phones in the evening.", "what you ate, watched, or bought"),
    s("teacher", "A teacher asks the class about homework.", "reading, writing, or listening"),
    s("flatmate", "A flatmate asks about your day.", "cleaning, a phone call, or a walk"),
    s("coach", "A coach asks what training you did.", "running, swimming, or playing football"),
  ],
  "a1-directions": [
    s("station", "Ask a passerby where the station is.", "the station and one direction"),
    s("pharmacy", "Ask a shop assistant where the nearest pharmacy is.", "a pharmacy, left or right, and a landmark"),
    s("toilet", "Ask a waiter in a restaurant where the toilets are.", "upstairs, downstairs, or at the back"),
    s("hotel", "Ask a hotel receptionist where the lift is.", "the lift, the stairs, and a floor"),
    s("bank", "Ask a police officer where a bank is.", "a bank, a cash machine, and a street"),
    s("library", "Ask a student on campus where the library is.", "the library, a building, and straight ahead"),
  ],
  "a1-routine": [
    s("classmate", "Tell a classmate what you do in the morning.", "breakfast, tea or coffee, and a time"),
    s("evening", "Tell a friend what you do in the evening.", "reading, cooking, or a walk"),
    s("weekend", "Tell a colleague what you usually do on Sundays.", "sleeping late, sport, or family"),
    s("doctor", "Answer a doctor who asks about your daily habits.", "sleep, water, and exercise"),
    s("host", "Tell a host family about your mornings.", "when you get up and what you eat"),
    s("commute", "Tell a neighbour how you get to work every day.", "the bus, a bike, or walking"),
  ],
  "a1-clarify": [
    s("repeat", "You missed a detail. Ask the other person to repeat it.", "a name, a number, or a time"),
    s("phone", "On the phone with a receptionist, you can't hear well.", "a time, a date, and speaking slowly"),
    s("shop", "A shop assistant says the price too fast.", "a price and slower speech"),
    s("tour", "A tour guide gives a meeting time you don't catch.", "a meeting point and a time"),
    s("teacher", "A teacher explains homework too quickly.", "a page number and a day"),
    s("waiter", "A waiter lists today's specials quickly.", "a dish and its name"),
  ],
  "a1-personal": [
    s("course", "Introduce yourself at a new course.", "that it is your first time there"),
    s("job", "Introduce yourself on your first day at a new job.", "your first day and your role"),
    s("club", "Introduce yourself at a new choir or sports club.", "your first time and how you heard of it"),
    s("city", "Talk to a local at a café in a city you just arrived in.", "your first visit and how many days you stay"),
    s("gym", "Talk to a trainer at a gym on your first visit.", "your first time and what you want to do"),
    s("meetup", "Introduce yourself at a language exchange meetup.", "your first meetup and the language you learn"),
  ],
  "a1-family": [
    s("neighbour", "Talk to a neighbour about your family.", "brothers and sisters"),
    s("photo", "Show a classmate a family photo on your phone.", "parents, a grandmother, and ages"),
    s("colleague", "A colleague asks if you have children.", "children, their ages, or a pet"),
    s("host", "Tell a host family about your family at home.", "siblings and where they live"),
    s("party", "Chat with a guest at a wedding.", "cousins, an aunt, or an uncle"),
    s("friend", "A new friend asks about your family.", "a big or small family and one detail"),
  ],
  "a1-missing": [
    s("classroom", "In a classroom, say you don't have something you need.", "a pen or paper"),
    s("office", "At a new office, say you don't have something.", "a key, a password, or a chair"),
    s("hotel", "At a hotel reception, say something is missing in the room.", "towels, soap, or a remote"),
    s("kitchen", "Cooking with a friend, say you don't have an ingredient.", "salt, eggs, or milk"),
    s("ticket", "On a train, tell the conductor you don't have something.", "a ticket, a card, or cash"),
    s("picnic", "At a picnic, say you don't have something.", "a knife, cups, or a blanket"),
  ],
  "a2-stock": [
    s("clothes", "Call a clothing shop to check if an item is still available.", "a jacket, a size, and a colour"),
    s("books", "Ask at a bookshop if a book is still in stock.", "a title, an edition, and ordering"),
    s("electronics", "Ask at an electronics shop about a model.", "headphones, a colour, and the next delivery"),
    s("tickets", "Call a theatre box office about tickets.", "seats for Saturday and a price range"),
    s("bakery", "Ask at a bakery late in the day.", "a cake, bread, and what is left"),
    s("shoes", "Ask at a shoe shop.", "boots, a size, and another branch"),
  ],
  "a2-reschedule": [
    s("doctor", "Call a doctor's practice to change an appointment.", "a weekday, work as the reason, and a new time"),
    s("hairdresser", "Call a hairdresser to move an appointment.", "a weekday, a family reason, and a new time"),
    s("tutor", "Message a tutor to move a lesson.", "an exam as the reason and another day"),
    s("dentist", "Call a dentist's reception.", "being ill as the reason and next week"),
    s("plumber", "Call a plumber who is coming to your flat.", "being away as the reason and a morning slot"),
    s("friend", "Tell a friend you can't make dinner.", "work as the reason and another evening"),
  ],
  "a2-directions": [
    s("station", "Ask how to get to the station.", "a bus line, a stop, and walking"),
    s("museum", "Ask how to get to a museum.", "a tram, changing lines, and a square"),
    s("hospital", "Ask how to get to a hospital.", "a taxi rank, a main road, and a roundabout"),
    s("stadium", "Ask how to get to a stadium on match day.", "the underground, a crowd, and an exit"),
    s("beach", "Ask a hotel receptionist how to get to the beach.", "a path, a bridge, and minutes on foot"),
    s("office", "Ask how to get to a government office.", "a building, a floor, and an entrance"),
  ],
  "a2-weekend": [
    s("seaside", "Chat with a colleague about the weekend.", "a trip to the seaside with family"),
    s("city", "Tell a friend about a weekend trip.", "a city, a museum, and a train"),
    s("mountains", "Tell a classmate about a hiking weekend.", "the mountains, a hut, and the weather"),
    s("wedding", "Tell a neighbour about a family wedding.", "a party, dancing, and relatives"),
    s("home", "Tell a colleague about a quiet weekend at home.", "a film, cooking, and friends visiting"),
    s("concert", "Tell a friend about a concert you went to.", "a band, tickets, and a late night"),
  ],
  "a2-plan": [
    s("meet", "Arrange to meet a friend.", "a day, a time, and a café"),
    s("cinema", "Plan a cinema evening with a friend.", "a film, a start time, and meeting outside"),
    s("study", "Arrange a study session with a classmate.", "the library, a day, and a time"),
    s("sport", "Arrange a tennis match with a colleague.", "a court, a weekday, and an hour"),
    s("lunch", "Arrange lunch with a former colleague.", "a restaurant, a day, and a time"),
    s("market", "Plan a trip to the market with a neighbour.", "Saturday morning and a meeting point"),
  ],
  "b1-exchange": [
    s("lamp", "Return an item you bought yesterday.", "a lamp that doesn't work and an exchange"),
    s("phone", "Return a phone case that doesn't fit.", "the wrong model and a refund"),
    s("jacket", "Return a jacket with a broken zip.", "the receipt and a replacement"),
    s("kettle", "Return a kettle that leaks.", "a guarantee and a new one"),
    s("online", "Call customer service about an online order.", "a damaged package and an exchange"),
    s("shoes", "Return shoes that hurt after one day.", "another size and store credit"),
  ],
  "b1-plan": [
    s("weather", "Plan an outing with a friend, with a backup for bad weather.", "rain and a cinema"),
    s("picnic", "Plan a picnic and what to do if it is too hot.", "a lake, shade, and an ice cream shop"),
    s("concert", "Plan to see an outdoor concert in case it sells out.", "tickets and a jazz bar"),
    s("cycling", "Plan a bike ride and what to do if a bike breaks.", "a repair shop and the train"),
    s("visit", "Plan a visit to a relative in case the train is late.", "a bus and a later time"),
    s("party", "Plan a birthday party in the garden in case of rain.", "the living room and a tent"),
  ],
  "b1-travel-problem": [
    s("connection", "At a travel desk, explain why you missed a connection.", "a late train and the next one"),
    s("flight", "At an airline desk, explain a missed flight.", "a traffic jam and rebooking"),
    s("bus", "Tell a hotel why you arrive late.", "a cancelled bus and a late check-in"),
    s("luggage", "At an airport, explain that your suitcase didn't arrive.", "a missing suitcase and a form"),
    s("ferry", "At a ferry port, explain why you missed the boat.", "a late taxi and the next crossing"),
    s("car", "Call a car rental office.", "a flat tyre and a replacement car"),
  ],
  "b1-advice": [
    s("job", "A friend is unsure how to follow up after a job application.", "calling and an email"),
    s("landlord", "A friend's heating is broken and the landlord doesn't answer.", "a letter and a neighbour"),
    s("sleep", "A colleague is sleeping badly.", "phones, coffee, and walks"),
    s("language", "A classmate wants to speak more confidently.", "a tandem partner and podcasts"),
    s("refund", "A friend never received an online order.", "customer service and the bank"),
    s("move", "A neighbour is moving to a new city.", "registering, a flat, and meeting people"),
  ],
  "b2-tradeoff": [
    s("repair", "A shop offers repair or replacement.", "time, cost, and a warranty"),
    s("delivery", "Choose between fast and cheap delivery.", "a price, days, and urgency"),
    s("flat", "Choose between a central flat and a bigger one outside the city.", "rent, space, and commuting"),
    s("course", "Choose between an online course and an evening class.", "flexibility, contact, and cost"),
    s("train", "Choose between the train and the car for a trip.", "time, price, and comfort"),
    s("phone", "Choose between two phone contracts.", "data, a monthly fee, and a minimum term"),
  ],
  "b2-negotiate": [
    s("deadline", "You and a colleague disagree about a deadline.", "an extra day and checking quality"),
    s("meeting", "Find a meeting day that suits a team.", "schedules, a room, and a compromise day"),
    s("budget", "Negotiate a project budget with a manager.", "cutting one item and keeping another"),
    s("shift", "Negotiate a shift swap with a coworker.", "a weekend shift and a weekday"),
    s("rent", "Negotiate with a landlord about repairs and rent.", "new windows and a small increase"),
    s("holiday", "Agree holiday dates within a team.", "overlapping weeks and cover"),
  ],
  "b2-process": [
    s("draft", "Explain a required step in a handover to a colleague.", "checking a draft before sending"),
    s("equipment", "Explain safety checks to a new team member.", "equipment that must be inspected"),
    s("invoice", "Explain how invoices are approved.", "a signature, a manager, and a deadline"),
    s("visa", "Explain an application process to a friend.", "documents, a stamp, and an appointment"),
    s("lab", "Explain lab procedures to a new student.", "samples that must be labelled and logged"),
    s("kitchen", "Explain hygiene rules to a new kitchen worker.", "surfaces that must be cleaned and checked"),
  ],
  "b2-report": [
    s("appointment", "Relay a short update from a colleague.", "an appointment that was confirmed"),
    s("delivery", "Relay what a supplier said on the phone.", "a delayed delivery and a new date"),
    s("doctor", "Tell a family member what the doctor said.", "test results and a follow-up"),
    s("manager", "Pass on what a manager announced.", "a new rule and when it starts"),
    s("neighbour", "Pass on what a neighbour said about the building.", "repairs and the water being off"),
    s("teacher", "Tell a parent what a teacher said.", "an exam date and homework"),
  ],
  "c1-concede": [
    s("repair", "Discuss repair versus replacement.", "an objection about cost and long-term value"),
    s("transport", "Debate a new bus line at a community meeting.", "cost and access to work"),
    s("remote", "Discuss remote work with a manager.", "team contact and productivity"),
    s("school", "Discuss a school's phone ban with other parents.", "safety and concentration"),
    s("energy", "Discuss solar panels for a building with neighbours.", "upfront cost and savings"),
    s("tourism", "Discuss tourism in a town with a local official.", "income and crowding"),
  ],
  "c1-qualify": [
    s("figures", "Discuss why a report's figures changed.", "a new data method and certainty"),
    s("order", "Discuss why a customer's order went missing.", "a wrong address and evidence"),
    s("survey", "Discuss surprising survey results.", "a small sample and a likely cause"),
    s("sales", "Discuss a drop in sales with a team.", "the season, prices, and competition"),
    s("health", "Discuss why patients are waiting longer at a clinic.", "staffing and a new system"),
    s("traffic", "Discuss why traffic increased in a district.", "roadworks and a new shopping centre"),
  ],
  "c1-register": [
    s("delay", "Brief a group after a meeting about a change.", "an unexpected delay and a new start"),
    s("venue", "Announce a change of venue to participants.", "a room that is unavailable and an online event"),
    s("policy", "Announce a new policy to staff.", "a new procedure and the reason for it"),
    s("budget", "Inform a committee about budget cuts.", "a reduced budget and priorities"),
    s("event", "Open a formal event with a short welcome.", "guests, the programme, and thanks"),
    s("closure", "Inform residents about a temporary closure.", "a library, renovations, and alternatives"),
  ],
  "c1-retrospect": [
    s("feedback", "Review a project setback.", "earlier feedback and a problem found too late"),
    s("deadline", "Review a missed deadline with a team.", "a reminder and planning"),
    s("event", "Review an event that went badly.", "bookings, weather, and a plan B"),
    s("launch", "Review a product launch.", "testing, users, and a bug"),
    s("hiring", "Review a hiring decision.", "references, interviews, and team fit"),
    s("move", "Review an office move.", "communication, timing, and lost equipment"),
  ],
};
