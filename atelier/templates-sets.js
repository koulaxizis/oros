// ============================================================
// orOS Atelier — Greek occasion sets (data only, wave A6b part 1 of
// the Canva-level plan, Chris 2026-12-22)
// Thirty occasions of the Greek year (ten in wave A6b part 1, twenty
// in wave 9), each as a set in three sizes that
// look alike: an Instagram post, a story and a printed piece (card,
// invitation, poster or flyer). Made the same way as templates.js
// (shapes, text, the bundled Tabler icons): free, offline, no image
// files. Each entry carries `set` (the occasion) so the library can
// show the set together; the category is "sets".
// A set is a theme (colours, icon, motif, texts) drawn by three
// layouts (square, tall, wide), all in fractions of the page, so a
// new occasion is a theme and its texts.
// ============================================================
(function (root) {
  "use strict";

  var TPL = typeof module !== "undefined" && module.exports ? require("./templates.js") : root.ATELIER_TEMPLATES;
  var H = TPL.h, tx = H.tx, sh = H.sh, ic = H.ic, ln = H.ln, MM = H.MM;
  var A4W = H.A4W, A4H = H.A4H, A5W = H.A5W, A5H = H.A5H;
  var IW = 127 * MM, IH = 178 * MM, PW = 148 * MM, PH = 105 * MM;

  // Texts by key: "t.<id>" the template's name, "t.<id>.tags" search
  // words, "set.<set>.<n>" the set's four texts (1 title, 2 subtitle,
  // 3 when / where, 4 a small line), "set.<set>" the set's name.
  var S = {
    en: {
      "tcat.sets": "Greek occasions",
      "set.easter": "Easter", "set.christmas": "Christmas", "set.newyear": "New Year",
      "set.march25": "25 March", "set.oct28": "28 October", "set.nameday": "Name day",
      "set.baptism": "Christening", "set.wedding": "Wedding", "set.carnival": "Carnival",
      "set.cleanmonday": "Clean Monday",
      "set.post": "post", "set.story": "story", "set.card": "card", "set.invite": "invitation",
      "set.poster": "poster", "set.flyer": "flyer",
      "set.easter.1": "Happy Easter", "set.easter.2": "Christ is risen!",
      "set.easter.3": "With love from the Papadopoulos family", "set.easter.4": "Easter 2027",
      "set.easter.tags": "easter pascha orthodox spring eggs candle wishes greece",
      "set.christmas.1": "Merry Christmas", "set.christmas.2": "and a happy new year",
      "set.christmas.3": "From all of us at The Little Café", "set.christmas.4": "Season's greetings",
      "set.christmas.tags": "christmas holidays winter tree gift wishes greece",
      "set.newyear.1": "Happy New Year 2027", "set.newyear.2": "Cutting of the vasilopita",
      "set.newyear.3": "Sunday 17 January, 11:00", "set.newyear.4": "Club hall · We look forward to seeing you",
      "set.newyear.tags": "new year vasilopita pie club association event january greece",
      "set.march25.1": "25 March", "set.march25.2": "Greek Independence Day",
      "set.march25.3": "School celebration · Wednesday 24 March, 10:00", "set.march25.4": "Yard of the 3rd Primary School",
      "set.march25.tags": "national holiday independence school celebration flag greece 1821",
      "set.oct28.1": "28 October", "set.oct28.2": "Ochi Day",
      "set.oct28.3": "Parade · Thursday 28 October, 11:00", "set.oct28.4": "Central square",
      "set.oct28.tags": "national holiday ochi day parade school flag greece 1940",
      "set.nameday.1": "Happy name day!", "set.nameday.2": "George, many happy returns",
      "set.nameday.3": "23 April · Open house from 19:00", "set.nameday.4": "With love",
      "set.nameday.tags": "name day celebration wishes party greece",
      "set.baptism.1": "My christening", "set.baptism.2": "Eleni",
      "set.baptism.3": "Sunday 6 June, 12:00 · Church of St Nicholas", "set.baptism.4": "Reception at Elia estate",
      "set.baptism.tags": "christening baptism baby girl boy church invitation greece",
      "set.wedding.1": "Save the date", "set.wedding.2": "Maria & Nikos",
      "set.wedding.3": "Saturday 11 September 2027 · Naxos", "set.wedding.4": "Invitation to follow",
      "set.wedding.tags": "wedding save the date marriage couple invitation greece island",
      "set.carnival.1": "Carnival party", "set.carnival.2": "Come in costume!",
      "set.carnival.3": "Saturday 6 March, 21:00", "set.carnival.4": "The best costume wins a prize",
      "set.carnival.tags": "carnival apokries party costume mask confetti greece",
      "set.cleanmonday.1": "Clean Monday", "set.cleanmonday.2": "Kites and a picnic on the hill",
      "set.cleanmonday.3": "Monday 15 March, from 11:00", "set.cleanmonday.4": "Lagana, taramas and music for everyone",
      "set.cleanmonday.tags": "clean monday kathara deftera koulouma kite picnic lent greece",
      // wave 9: twenty more occasions
      "set.valentine": "Valentine's Day",
      "set.valentine.1": "Valentine's Day", "set.valentine.2": "You are my favourite person",
      "set.valentine.3": "Dinner for two · Saturday 14 February, 21:00", "set.valentine.4": "With all my love",
      "set.valentine.tags": "valentine love heart couple february romantic wishes",
      "set.mothersday": "Mother's Day",
      "set.mothersday.1": "Happy Mother's Day", "set.mothersday.2": "Thank you for everything",
      "set.mothersday.3": "Sunday 9 May · Lunch at home", "set.mothersday.4": "With love, Anna and Kostas",
      "set.mothersday.tags": "mothers day mom mum flowers may wishes family",
      "set.fathersday": "Father's Day",
      "set.fathersday.1": "Happy Father's Day", "set.fathersday.2": "The best dad in the world",
      "set.fathersday.3": "Sunday 20 June · A day just for you", "set.fathersday.4": "Love, your children",
      "set.fathersday.tags": "fathers day dad gift june wishes family",
      "set.birthday": "Birthday",
      "set.birthday.1": "Birthday party!", "set.birthday.2": "Sofia turns 7",
      "set.birthday.3": "Saturday 15 May, 17:00 · Fun Park", "set.birthday.4": "Please let us know by 10 May",
      "set.birthday.tags": "birthday party kids cake balloons invitation",
      "set.graduation": "Graduation",
      "set.graduation.1": "Graduation", "set.graduation.2": "Class of 2027",
      "set.graduation.3": "Friday 25 June, 19:00 · School yard", "set.graduation.4": "Families and friends welcome",
      "set.graduation.tags": "graduation school university ceremony class june",
      "set.backtoschool": "Back to school",
      "set.backtoschool.1": "Back to school", "set.backtoschool.2": "A new year of learning begins",
      "set.backtoschool.3": "Blessing of the school year · Monday 13 September, 9:00", "set.backtoschool.4": "2nd Primary School",
      "set.backtoschool.tags": "back to school september school year blessing pupils",
      "set.engagement": "Engagement",
      "set.engagement.1": "Our engagement", "set.engagement.2": "Eleni & Yannis",
      "set.engagement.3": "Party · Saturday 18 June, 20:30", "set.engagement.4": "Come and celebrate with us",
      "set.engagement.tags": "engagement couple rings party invitation",
      "set.anniversary": "Anniversary",
      "set.anniversary.1": "Happy anniversary", "set.anniversary.2": "Ten years together",
      "set.anniversary.3": "Since 12 July 2017", "set.anniversary.4": "And many more to come",
      "set.anniversary.tags": "anniversary couple love years together wishes",
      "set.panigiri": "Village feast",
      "set.panigiri.1": "Village feast", "set.panigiri.2": "of the Virgin Mary · 15 August",
      "set.panigiri.3": "Live music from 21:00 · Village square", "set.panigiri.4": "Food, wine and dancing till dawn",
      "set.panigiri.tags": "village feast panigyri festival august music dancing",
      "set.harvest": "Grape harvest",
      "set.harvest.1": "Grape harvest festival", "set.harvest.2": "Wine, music and must",
      "set.harvest.3": "Saturday 11 September, from 18:00", "set.harvest.4": "Ktima Liakou winery",
      "set.harvest.tags": "grape harvest wine festival winery september",
      "set.tsiknopempti": "Tsiknopempti",
      "set.tsiknopempti.1": "Tsiknopempti", "set.tsiknopempti.2": "Grill night!",
      "set.tsiknopempti.3": "Thursday 4 March, from 20:00", "set.tsiknopempti.4": "The Corner Taverna · Book a table",
      "set.tsiknopempti.tags": "tsiknopempti carnival grill taverna meat night",
      "set.epiphany": "Epiphany",
      "set.epiphany.1": "Epiphany", "set.epiphany.2": "Blessing of the waters",
      "set.epiphany.3": "Wednesday 6 January, 11:00 · Old harbour", "set.epiphany.4": "Many happy returns to all who celebrate",
      "set.epiphany.tags": "epiphany theophany blessing of the waters january cross harbour",
      "set.mayday": "May Day",
      "set.mayday.1": "Happy May Day", "set.mayday.2": "A spring picnic with flowers",
      "set.mayday.3": "Saturday 1 May, from 11:00 · Town park", "set.mayday.4": "Bring a wreath, we bring the music",
      "set.mayday.tags": "may day spring flowers wreath picnic park",
      "set.theatre": "Theatre",
      "set.theatre.1": "Theatre night", "set.theatre.2": "The Birds by Aristophanes",
      "set.theatre.3": "Friday 9 July, 21:00 · Open-air theatre", "set.theatre.4": "Tickets at the door · 10 €",
      "set.theatre.tags": "theatre play performance stage tickets summer",
      "set.bookevent": "Book presentation",
      "set.bookevent.1": "Book presentation", "set.bookevent.2": "“The Salt Road” by Maria Ioannou",
      "set.bookevent.3": "Thursday 14 October, 19:30 · Town library", "set.bookevent.4": "The author will sign copies",
      "set.bookevent.tags": "book presentation launch author reading library publisher",
      "set.concert": "Concert",
      "set.concert.1": "Live concert", "set.concert.2": "The Night Birds",
      "set.concert.3": "Saturday 24 July, 22:00 · Harbour stage", "set.concert.4": "Free entry",
      "set.concert.tags": "concert live music band gig stage summer",
      "set.opening": "Grand opening",
      "set.opening.1": "Grand opening", "set.opening.2": "The Little Bakery opens its doors",
      "set.opening.3": "Saturday 2 October, from 10:00 · 14 Ermou Street", "set.opening.4": "A treat for everyone who visits",
      "set.opening.tags": "grand opening new shop store business launch",
      "set.sale": "Sale",
      "set.sale.1": "Sale", "set.sale.2": "Up to 50% off",
      "set.sale.3": "From Monday 12 July · In the shop and online", "set.sale.4": "While stocks last",
      "set.sale.tags": "sale discount offer shop summer winter percent",
      "set.memorial": "Memorial",
      "set.memorial.1": "Memorial service", "set.memorial.2": "for our beloved Georgios Nikolaou",
      "set.memorial.3": "Sunday 7 November, 10:00 · Church of St Demetrios", "set.memorial.4": "The family",
      "set.memorial.tags": "memorial service remembrance church family",
      "set.summer": "Summer",
      "set.summer.1": "Hello summer", "set.summer.2": "Sun, sea and long evenings",
      "set.summer.3": "Our summer hours: 9:00–23:00", "set.summer.4": "See you at the beach bar",
      "set.summer.tags": "summer beach sea holidays hours island"
    },
    el: {
      "tcat.sets": "Ελληνικές γιορτές",
      "set.easter": "Πάσχα", "set.christmas": "Χριστούγεννα", "set.newyear": "Πρωτοχρονιά",
      "set.march25": "25η Μαρτίου", "set.oct28": "28η Οκτωβρίου", "set.nameday": "Ονομαστική γιορτή",
      "set.baptism": "Βάφτιση", "set.wedding": "Γάμος", "set.carnival": "Απόκριες",
      "set.cleanmonday": "Καθαρά Δευτέρα",
      "set.post": "ανάρτηση", "set.story": "story", "set.card": "κάρτα", "set.invite": "πρόσκληση",
      "set.poster": "αφίσα", "set.flyer": "φυλλάδιο",
      "set.easter.1": "Καλό Πάσχα", "set.easter.2": "Χριστός Ανέστη!",
      "set.easter.3": "Με αγάπη, η οικογένεια Παπαδοπούλου", "set.easter.4": "Πάσχα 2027",
      "set.easter.tags": "πάσχα ανάσταση λαμπάδα αυγά άνοιξη ευχές",
      "set.christmas.1": "Καλά Χριστούγεννα", "set.christmas.2": "και ευτυχισμένο το νέο έτος",
      "set.christmas.3": "Από όλους εμάς στο Μικρό Καφέ", "set.christmas.4": "Χρόνια πολλά",
      "set.christmas.tags": "χριστούγεννα γιορτές χειμώνας δέντρο δώρο ευχές",
      "set.newyear.1": "Καλή χρονιά 2027", "set.newyear.2": "Κοπή της βασιλόπιτας",
      "set.newyear.3": "Κυριακή 17 Ιανουαρίου, 11:00", "set.newyear.4": "Αίθουσα του συλλόγου · Σας περιμένουμε",
      "set.newyear.tags": "πρωτοχρονιά βασιλόπιτα πίτα σύλλογος εκδήλωση ιανουάριος",
      "set.march25.1": "25η Μαρτίου", "set.march25.2": "Χρόνια πολλά, Ελλάδα!",
      "set.march25.3": "Σχολική γιορτή · Τετάρτη 24 Μαρτίου, 10:00", "set.march25.4": "Αυλή του 3ου Δημοτικού Σχολείου",
      "set.march25.tags": "εθνική γιορτή επανάσταση σχολείο γιορτή σημαία 1821",
      "set.oct28.1": "28η Οκτωβρίου", "set.oct28.2": "Επέτειος του ΟΧΙ",
      "set.oct28.3": "Παρέλαση · Πέμπτη 28 Οκτωβρίου, 11:00", "set.oct28.4": "Κεντρική πλατεία",
      "set.oct28.tags": "εθνική γιορτή όχι παρέλαση σχολείο σημαία 1940",
      "set.nameday.1": "Χρόνια πολλά!", "set.nameday.2": "Γιώργο, να τα εκατοστήσεις",
      "set.nameday.3": "23 Απριλίου · Ανοιχτό σπίτι από τις 19:00", "set.nameday.4": "Με αγάπη",
      "set.nameday.tags": "ονομαστική γιορτή ευχές πάρτι χρόνια πολλά",
      "set.baptism.1": "Η βάφτισή μου", "set.baptism.2": "Ελένη",
      "set.baptism.3": "Κυριακή 6 Ιουνίου, 12:00 · Ιερός Ναός Αγίου Νικολάου", "set.baptism.4": "Δεξίωση στο κτήμα Ελιά",
      "set.baptism.tags": "βάφτιση βαπτίσεις μωρό κορίτσι αγόρι εκκλησία πρόσκληση",
      "set.wedding.1": "Κρατήστε την ημερομηνία", "set.wedding.2": "Μαρία & Νίκος",
      "set.wedding.3": "Σάββατο 11 Σεπτεμβρίου 2027 · Νάξος", "set.wedding.4": "Η πρόσκληση θα ακολουθήσει",
      "set.wedding.tags": "γάμος ημερομηνία ζευγάρι πρόσκληση νησί",
      "set.carnival.1": "Αποκριάτικο πάρτι", "set.carnival.2": "Έλα μασκαρεμένος!",
      "set.carnival.3": "Σάββατο 6 Μαρτίου, 21:00", "set.carnival.4": "Η καλύτερη στολή κερδίζει δώρο",
      "set.carnival.tags": "απόκριες καρναβάλι πάρτι στολή μάσκα κομφετί",
      "set.cleanmonday.1": "Καθαρά Δευτέρα", "set.cleanmonday.2": "Κούλουμα και χαρταετοί στον λόφο",
      "set.cleanmonday.3": "Δευτέρα 15 Μαρτίου, από τις 11:00", "set.cleanmonday.4": "Λαγάνα, ταραμάς και μουσική για όλους",
      "set.cleanmonday.tags": "καθαρά δευτέρα κούλουμα χαρταετός πικνίκ σαρακοστή",
      // wave 9: twenty more occasions
      "set.valentine": "Άγιος Βαλεντίνος",
      "set.valentine.1": "Αγίου Βαλεντίνου", "set.valentine.2": "Είσαι ο αγαπημένος μου άνθρωπος",
      "set.valentine.3": "Δείπνο για δύο · Σάββατο 14 Φεβρουαρίου, 21:00", "set.valentine.4": "Με όλη μου την αγάπη",
      "set.valentine.tags": "άγιος βαλεντίνος αγάπη καρδιά ζευγάρι φεβρουάριος ευχές",
      "set.mothersday": "Γιορτή της μητέρας",
      "set.mothersday.1": "Χρόνια πολλά, μαμά", "set.mothersday.2": "Ευχαριστώ για όλα",
      "set.mothersday.3": "Κυριακή 9 Μαΐου · Τραπέζι στο σπίτι", "set.mothersday.4": "Με αγάπη, η Άννα και ο Κώστας",
      "set.mothersday.tags": "γιορτή της μητέρας μαμά λουλούδια μάιος ευχές οικογένεια",
      "set.fathersday": "Γιορτή του πατέρα",
      "set.fathersday.1": "Χρόνια πολλά, μπαμπά", "set.fathersday.2": "Ο καλύτερος μπαμπάς του κόσμου",
      "set.fathersday.3": "Κυριακή 20 Ιουνίου · Μια μέρα μόνο για σένα", "set.fathersday.4": "Με αγάπη, τα παιδιά σου",
      "set.fathersday.tags": "γιορτή του πατέρα μπαμπάς δώρο ιούνιος ευχές οικογένεια",
      "set.birthday": "Γενέθλια",
      "set.birthday.1": "Πάρτι γενεθλίων!", "set.birthday.2": "Η Σοφία γίνεται 7",
      "set.birthday.3": "Σάββατο 15 Μαΐου, 17:00 · Fun Park", "set.birthday.4": "Πες μας αν θα έρθεις ως τις 10 Μαΐου",
      "set.birthday.tags": "γενέθλια πάρτι παιδικό τούρτα μπαλόνια πρόσκληση",
      "set.graduation": "Αποφοίτηση",
      "set.graduation.1": "Αποφοίτηση", "set.graduation.2": "Τάξη του 2027",
      "set.graduation.3": "Παρασκευή 25 Ιουνίου, 19:00 · Αυλή του σχολείου", "set.graduation.4": "Γονείς και φίλοι ευπρόσδεκτοι",
      "set.graduation.tags": "αποφοίτηση σχολείο πανεπιστήμιο τελετή τάξη ιούνιος",
      "set.backtoschool": "Νέα σχολική χρονιά",
      "set.backtoschool.1": "Καλή σχολική χρονιά", "set.backtoschool.2": "Ξεκινά μια νέα χρονιά γνώσης",
      "set.backtoschool.3": "Αγιασμός · Δευτέρα 13 Σεπτεμβρίου, 9:00", "set.backtoschool.4": "2ο Δημοτικό Σχολείο",
      "set.backtoschool.tags": "σχολική χρονιά σεπτέμβριος αγιασμός σχολείο μαθητές",
      "set.engagement": "Αρραβώνας",
      "set.engagement.1": "Ο αρραβώνας μας", "set.engagement.2": "Ελένη & Γιάννης",
      "set.engagement.3": "Γιορτή · Σάββατο 18 Ιουνίου, 20:30", "set.engagement.4": "Έλα να το γιορτάσουμε μαζί",
      "set.engagement.tags": "αρραβώνας ζευγάρι δαχτυλίδια γιορτή πρόσκληση",
      "set.anniversary": "Επέτειος",
      "set.anniversary.1": "Χρόνια πολλά, αγάπη μου", "set.anniversary.2": "Δέκα χρόνια μαζί",
      "set.anniversary.3": "Από τις 12 Ιουλίου 2017", "set.anniversary.4": "Και σε πολλά ακόμα",
      "set.anniversary.tags": "επέτειος ζευγάρι αγάπη χρόνια μαζί ευχές",
      "set.panigiri": "Πανηγύρι",
      "set.panigiri.1": "Πανηγύρι", "set.panigiri.2": "της Παναγίας · 15 Αυγούστου",
      "set.panigiri.3": "Ζωντανή μουσική από τις 21:00 · Πλατεία του χωριού", "set.panigiri.4": "Φαγητό, κρασί και χορός ως το πρωί",
      "set.panigiri.tags": "πανηγύρι χωριό δεκαπενταύγουστος γιορτή μουσική χορός",
      "set.harvest": "Τρύγος",
      "set.harvest.1": "Γιορτή του τρύγου", "set.harvest.2": "Κρασί, μουσική και μούστος",
      "set.harvest.3": "Σάββατο 11 Σεπτεμβρίου, από τις 18:00", "set.harvest.4": "Οινοποιείο Κτήμα Λιάκου",
      "set.harvest.tags": "τρύγος κρασί γιορτή οινοποιείο σεπτέμβριος",
      "set.tsiknopempti": "Τσικνοπέμπτη",
      "set.tsiknopempti.1": "Τσικνοπέμπτη", "set.tsiknopempti.2": "Βραδιά της ψησταριάς!",
      "set.tsiknopempti.3": "Πέμπτη 4 Μαρτίου, από τις 20:00", "set.tsiknopempti.4": "Ταβέρνα η Γωνιά · Κλείσε τραπέζι",
      "set.tsiknopempti.tags": "τσικνοπέμπτη απόκριες ψησταριά ταβέρνα κρέας βραδιά",
      "set.epiphany": "Θεοφάνια",
      "set.epiphany.1": "Θεοφάνια", "set.epiphany.2": "Ο Αγιασμός των υδάτων",
      "set.epiphany.3": "Τετάρτη 6 Ιανουαρίου, 11:00 · Παλιό λιμάνι", "set.epiphany.4": "Χρόνια πολλά σε όσους γιορτάζουν",
      "set.epiphany.tags": "θεοφάνια φώτα αγιασμός υδάτων ιανουάριος σταυρός λιμάνι",
      "set.mayday": "Πρωτομαγιά",
      "set.mayday.1": "Καλή Πρωτομαγιά", "set.mayday.2": "Πικνίκ με λουλούδια",
      "set.mayday.3": "Σάββατο 1 Μαΐου, από τις 11:00 · Δημοτικό πάρκο", "set.mayday.4": "Φέρε στεφάνι, φέρνουμε τη μουσική",
      "set.mayday.tags": "πρωτομαγιά άνοιξη λουλούδια στεφάνι πικνίκ πάρκο",
      "set.theatre": "Θέατρο",
      "set.theatre.1": "Θεατρική βραδιά", "set.theatre.2": "Οι Όρνιθες του Αριστοφάνη",
      "set.theatre.3": "Παρασκευή 9 Ιουλίου, 21:00 · Υπαίθριο θέατρο", "set.theatre.4": "Εισιτήρια στην είσοδο · 10 €",
      "set.theatre.tags": "θέατρο παράσταση σκηνή εισιτήρια καλοκαίρι",
      "set.bookevent": "Παρουσίαση βιβλίου",
      "set.bookevent.1": "Παρουσίαση βιβλίου", "set.bookevent.2": "«Ο δρόμος του αλατιού» της Μαρίας Ιωάννου",
      "set.bookevent.3": "Πέμπτη 14 Οκτωβρίου, 19:30 · Δημοτική βιβλιοθήκη", "set.bookevent.4": "Η συγγραφέας θα υπογράψει αντίτυπα",
      "set.bookevent.tags": "παρουσίαση βιβλίου συγγραφέας ανάγνωση βιβλιοθήκη εκδόσεις",
      "set.concert": "Συναυλία",
      "set.concert.1": "Συναυλία", "set.concert.2": "Τα Νυχτοπούλια",
      "set.concert.3": "Σάββατο 24 Ιουλίου, 22:00 · Σκηνή του λιμανιού", "set.concert.4": "Ελεύθερη είσοδος",
      "set.concert.tags": "συναυλία ζωντανή μουσική συγκρότημα σκηνή καλοκαίρι",
      "set.opening": "Εγκαίνια",
      "set.opening.1": "Εγκαίνια", "set.opening.2": "Ο Μικρός Φούρνος ανοίγει τις πόρτες του",
      "set.opening.3": "Σάββατο 2 Οκτωβρίου, από τις 10:00 · Ερμού 14", "set.opening.4": "Κέρασμα για όλους",
      "set.opening.tags": "εγκαίνια νέο μαγαζί κατάστημα επιχείρηση άνοιγμα",
      "set.sale": "Εκπτώσεις",
      "set.sale.1": "Εκπτώσεις", "set.sale.2": "Έως 50%",
      "set.sale.3": "Από Δευτέρα 12 Ιουλίου · Στο κατάστημα και online", "set.sale.4": "Μέχρι εξαντλήσεως",
      "set.sale.tags": "εκπτώσεις προσφορά κατάστημα καλοκαίρι χειμώνας ποσοστό",
      "set.memorial": "Μνημόσυνο",
      "set.memorial.1": "Μνημόσυνο", "set.memorial.2": "του αγαπημένου μας Γεωργίου Νικολάου",
      "set.memorial.3": "Κυριακή 7 Νοεμβρίου, 10:00 · Ιερός Ναός Αγίου Δημητρίου", "set.memorial.4": "Η οικογένεια",
      "set.memorial.tags": "μνημόσυνο μνήμη εκκλησία οικογένεια",
      "set.summer": "Καλοκαίρι",
      "set.summer.1": "Καλό καλοκαίρι", "set.summer.2": "Ήλιος, θάλασσα και μεγάλα βράδια",
      "set.summer.3": "Θερινό ωράριο: 9:00–23:00", "set.summer.4": "Τα λέμε στο beach bar",
      "set.summer.tags": "καλοκαίρι παραλία θάλασσα διακοπές ωράριο νησί"
    }
  };
  var STRS = H.strings(S), L = STRS.L, PACK = H.PACK;

  // ---------- themes ----------
  // bg page, ink text, accent the motif, acc2 a second motif colour,
  // soft a pale shape behind the icon; ico a Tabler icon; motif one of
  // sun | arch | frame | meander | confetti | kite | rings.
  var THEMES = [
    { set: "easter", bg: "#fff8ec", ink: "#5a1e1e", accent: "#c0392b", acc2: "#f2b134", soft: "#fde7c8", ico: "candle", motif: "arch", print: "card" },
    { set: "christmas", bg: "#123524", ink: "#fdf6e3", accent: "#c8102e", acc2: "#e9c46a", sub: "#e9c46a", soft: "#1d4d35", ico: "christmas-tree", motif: "confetti", print: "card" },
    { set: "newyear", bg: "#1b1f3b", ink: "#ffffff", accent: "#e9c46a", acc2: "#f4a261", soft: "#2b3163", ico: "sparkles", motif: "confetti", print: "invite" },
    { set: "march25", bg: "#ffffff", ink: "#0d3b8c", accent: "#0d5eaf", acc2: "#0d5eaf", soft: "#e6efff", ico: "flag", motif: "meander", print: "poster" },
    { set: "oct28", bg: "#f4f7fb", ink: "#0b2f6b", accent: "#0d5eaf", acc2: "#7fa7e0", soft: "#dde8f7", ico: "flag", motif: "meander", print: "poster" },
    { set: "nameday", bg: "#fff1f2", ink: "#4a1d3f", accent: "#e11d74", acc2: "#f9a8d4", soft: "#ffe4ec", ico: "cake", motif: "confetti", print: "card" },
    { set: "baptism", bg: "#f5f9ff", ink: "#29425e", accent: "#8fb8de", sub: "#3f6f9e", acc2: "#f2c6d4", soft: "#e3eefa", ico: "baby-carriage", motif: "frame", print: "invite" },
    { set: "wedding", bg: "#fbf8f3", ink: "#3d3a35", accent: "#b08d57", sub: "#86663a", acc2: "#d9c7a7", soft: "#f1e9dc", ico: "heart", motif: "rings", print: "invite" },
    { set: "carnival", bg: "#2a0845", ink: "#ffffff", accent: "#ff4f9a", acc2: "#ffd23f", soft: "#4b1474", ico: "mask", motif: "confetti", print: "poster" },
    { set: "cleanmonday", bg: "#e8f6ff", ink: "#12395b", accent: "#ff7a45", sub: "#b8431a", acc2: "#2bb673", soft: "#ffffff", ico: "wind", motif: "kite", print: "flyer" },
    // wave 9
    { set: "valentine", bg: "#fff0f3", ink: "#5c1030", accent: "#e63946", sub: "#b5172b", acc2: "#ff8fab", soft: "#ffd6e0", ico: "heart", motif: "confetti", print: "card" },
    { set: "mothersday", bg: "#fdf6f0", ink: "#4a2c2a", accent: "#d9779b", sub: "#a8456b", acc2: "#f6bd60", soft: "#fbe3e8", ico: "flower", motif: "arch", print: "card" },
    { set: "fathersday", bg: "#f2f5f8", ink: "#1f3a4d", accent: "#2a6f97", sub: "#2a6f97", acc2: "#f4a261", soft: "#dceaf3", ico: "gift", motif: "frame", print: "card" },
    { set: "birthday", bg: "#fffbea", ink: "#3d2c00", accent: "#ff6b6b", sub: "#c0392b", acc2: "#4ecdc4", soft: "#fff1b8", ico: "cake", motif: "confetti", print: "invite" },
    { set: "graduation", bg: "#0f2742", ink: "#ffffff", accent: "#e9c46a", acc2: "#8ecae6", soft: "#1b3d63", ico: "school", motif: "frame", print: "invite" },
    { set: "backtoschool", bg: "#f0f7ff", ink: "#1d3557", accent: "#e63946", sub: "#b5262f", acc2: "#f4a261", soft: "#dbeafe", ico: "book", motif: "confetti", print: "flyer" },
    { set: "engagement", bg: "#fdf9f6", ink: "#3b302a", accent: "#c08a5b", sub: "#8c5a32", acc2: "#e8cfc0", soft: "#f6ebe3", ico: "heart", motif: "rings", print: "invite" },
    { set: "anniversary", bg: "#2b1b2e", ink: "#fdf3f7", accent: "#e8a0bf", acc2: "#c9a227", soft: "#43304a", ico: "heart", motif: "frame", print: "card" },
    { set: "panigiri", bg: "#fff4e0", ink: "#3a1f04", accent: "#d1495b", sub: "#a3283a", acc2: "#00798c", soft: "#ffe1b0", ico: "music", motif: "confetti", print: "poster" },
    { set: "harvest", bg: "#f7efe5", ink: "#3c1a3d", accent: "#7b2d6b", sub: "#7b2d6b", acc2: "#8a9a5b", soft: "#ecdcc9", ico: "bottle", motif: "sun", print: "poster" },
    { set: "tsiknopempti", bg: "#2d1b12", ink: "#fff3e6", accent: "#ff7b25", acc2: "#ffd166", soft: "#4a2e1f", ico: "grill", motif: "confetti", print: "flyer" },
    { set: "epiphany", bg: "#eef8fb", ink: "#0b3954", accent: "#087e8b", sub: "#06606a", acc2: "#7fc8d6", soft: "#d4eef3", ico: "droplet", motif: "frame", print: "poster" },
    { set: "mayday", bg: "#f3faef", ink: "#23411f", accent: "#e76f51", sub: "#b04a2f", acc2: "#8ab17d", soft: "#dcefd2", ico: "flower", motif: "arch", print: "flyer" },
    { set: "theatre", bg: "#1a1423", ink: "#f8f1e7", accent: "#c9a227", acc2: "#b23a48", soft: "#2c2238", ico: "ticket", motif: "frame", print: "poster" },
    { set: "bookevent", bg: "#f6f1e9", ink: "#2b2420", accent: "#8c4f2b", sub: "#8c4f2b", acc2: "#c9a66b", soft: "#ebe0cf", ico: "book", motif: "arch", print: "poster" },
    { set: "concert", bg: "#0d0d1a", ink: "#ffffff", accent: "#ff2e88", acc2: "#00e5ff", soft: "#1f1f3a", ico: "microphone", motif: "confetti", print: "poster" },
    { set: "opening", bg: "#fffdf7", ink: "#1c2a39", accent: "#e76f51", sub: "#b04a2f", acc2: "#2a9d8f", soft: "#fcefdc", ico: "building-store", motif: "confetti", print: "flyer" },
    { set: "sale", bg: "#ffe94d", ink: "#1a1a1a", accent: "#e63946", sub: "#b5172b", acc2: "#1a1a1a", soft: "#fff6a6", ico: "discount", motif: "sun", print: "poster" },
    { set: "memorial", bg: "#f7f5f2", ink: "#2f2f2f", accent: "#6b6b6b", sub: "#4a4a4a", acc2: "#b9b1a6", soft: "#ebe7e1", ico: "candle", motif: "frame", print: "card" },
    { set: "summer", bg: "#e6f7ff", ink: "#053a5c", accent: "#ff9f1c", sub: "#9a5200", acc2: "#2ec4b6", soft: "#ffffff", ico: "beach", motif: "sun", print: "flyer" }
  ];

  // ---------- motifs (W × H page, u = the short side) ----------
  // a Greek key band, `n` keys across, from y
  function meander(W, y, n, col, sw) {
    var u = W / n, out = [], k = u * 0.8, m = u * 0.1;
    for (var i = 0; i < n; i++) {
      var x = i * u + m;
      out.push(ln(x, y + k, 0, -k, col, sw));            // up
      out.push(ln(x, y, k, 0, col, sw));                 // right
      out.push(ln(x + k, y, 0, k * 0.7, col, sw));       // down
      out.push(ln(x + k, y + k * 0.7, -k * 0.45, 0, col, sw));   // left
      out.push(ln(x + k * 0.55, y + k * 0.7, 0, -k * 0.35, col, sw));  // up
    }
    out.push(ln(0, y + k, W, 0, col, sw));               // the base under all keys
    return out;
  }
  // confetti along the edges, away from the texts in the middle
  var DOTS = [[0.08, 0.1, 1], [0.86, 0.07, 0.7], [0.05, 0.3, 0.5], [0.93, 0.3, 1.1], [0.05, 0.55, 0.8], [0.94, 0.6, 0.6],
    [0.07, 0.9, 1], [0.92, 0.93, 0.9], [0.5, 0.04, 0.6], [0.35, 0.96, 0.7]];
  function motif(th, W, H, top, c) {
    var u = Math.min(W, H), out = [];
    if (th.motif === "sun") {
      out.push(sh("circle", W - u * 0.45, -u * 0.25, u * 0.7, u * 0.7, th.accent, { op: 85 }));
    } else if (th.motif === "arch") {
      out.push(sh("arch", W / 2 - c * 0.7, top - c * 0.15, c * 1.4, c * 1.35, th.soft));
      out.push(sh("circle", -u * 0.18, H - u * 0.3, u * 0.5, u * 0.5, th.acc2, { op: 35 }));
      out.push(sh("circle", W - u * 0.28, -u * 0.12, u * 0.4, u * 0.4, th.accent, { op: 20 }));
    } else if (th.motif === "frame") {
      var p = u * 0.05;
      out.push(sh("rounded", p, p, W - 2 * p, H - 2 * p, "", { sc: th.accent, sw: Math.max(2, u * 0.006), rd: 8 }));
      out.push(sh("rounded", p * 1.6, p * 1.6, W - 3.2 * p, H - 3.2 * p, "", { sc: th.acc2, sw: Math.max(1, u * 0.003), rd: 8 }));
      out.push(sh("circle", W / 2 - c / 2, top, c, c, th.soft));
    } else if (th.motif === "meander") {
      var n = Math.max(6, Math.round(W / (u * 0.14)));
      out = out.concat(meander(W, u * 0.04, n, th.accent, Math.max(2, u * 0.006)));
      out = out.concat(meander(W, H - u * 0.04 - W / n * 0.8, n, th.accent, Math.max(2, u * 0.006)));
      out.push(sh("circle", W / 2 - c / 2, top, c, c, th.soft));
    } else if (th.motif === "confetti") {
      DOTS.forEach(function (d, i) {
        var s = u * 0.035 * d[2];
        out.push(sh(i % 3 === 0 ? "star" : "circle", W * d[0] - s / 2, H * d[1] - s / 2, s, s, i % 2 ? th.accent : th.acc2, { op: 90 }));
      });
      out.push(sh("circle", W / 2 - c / 2, top, c, c, th.soft));
    } else if (th.motif === "rings") {
      var r = c * 0.75;
      out.push(sh("circle", W / 2 - r * 0.85, top + c * 0.12, r, r, "", { sc: th.accent, sw: Math.max(2, u * 0.008) }));
      out.push(sh("circle", W / 2 - r * 0.15, top + c * 0.12, r, r, "", { sc: th.acc2, sw: Math.max(2, u * 0.008) }));
      out.push(sh("rounded", u * 0.06, u * 0.06, W - u * 0.12, H - u * 0.12, "", { sc: th.acc2, sw: Math.max(1, u * 0.003), rd: 4 }));
    } else if (th.motif === "kite") {
      var kw = c * 0.55, kx = W / 2 - kw / 2, ky = top;
      out.push(sh("circle", -u * 0.2, H - u * 0.25, u * 0.7, u * 0.5, th.acc2, { op: 30 }));
      out.push(sh("diamond", kx, ky, kw, kw * 1.3, th.accent));
      out.push(ln(kx + kw / 2, ky + kw * 1.3, u * 0.12, u * 0.08, th.ink, Math.max(1, u * 0.004)));
      out.push(sh("diamond", W * 0.14, ky + c * 0.3, kw * 0.6, kw * 0.78, th.acc2));
      out.push(ln(W * 0.14 + kw * 0.3, ky + c * 0.3 + kw * 0.78, u * 0.08, u * 0.05, th.ink, Math.max(1, u * 0.003)));
    }
    return out;
  }
  // the icon of the set, in the middle of its pale shape (c × c from top)
  function icon(th, W, top, c) {
    if (th.motif === "rings" || th.motif === "kite") return [];
    var size = c * 0.5;
    return [ic(th.ico, W / 2 - size / 2, top + (c - size) / 2, size, th.accent, { sw: 1.4 })];
  }
  function texts(th, W, x, w, y, u, sizes, al) {
    var k = "set." + th.set + ".", o = al ? { al: al } : { al: "c" };
    function mix(a) { var r = {}; Object.keys(o).forEach(function (q) { r[q] = o[q]; }); Object.keys(a).forEach(function (q) { r[q] = a[q]; }); return r; }
    return [
      tx(x, y[0], w, L(k + "1"), mix({ font: "serif", b: 1, size: u * sizes[0], fc: th.ink, lh: 110 })),
      tx(x, y[1], w, L(k + "2"), mix({ font: "serif", i: 1, size: u * sizes[1], fc: th.sub || th.accent, lh: 115 })),
      tx(x, y[2], w, L(k + "3"), mix({ size: u * sizes[2], fc: th.ink, lh: 125 })),
      tx(x, y[3], w, L(k + "4"), mix({ size: u * sizes[3], fc: th.ink, op: 80, tr: 40, lh: 125 }))
    ];
  }

  // ---------- layouts ----------
  // How tall a text of the set will be (lines estimated from the longer
  // of its English and Greek texts; ~0.56 em a letter): the layouts
  // stack the texts from these, so nothing overlaps in either language.
  var LH = [1.38, 1.38, 1.42, 1.42];   // a text box is about 1.36 × its size for one line
  // lines of a text that wraps at whole words, cap letters a line
  function wrapLines(s, cap) {
    var n = 1, used = 0;
    s.split(/\s+/).forEach(function (wd) {
      var l = wd.length;
      if (!used) { used = l; n += Math.max(0, Math.ceil(l / cap) - 1); return; }
      if (used + 1 + l <= cap) used += 1 + l;
      else { n += Math.ceil(l / cap); used = l > cap ? l % cap || cap : l; }
    });
    return n;
  }
  function heights(th, w, u, f) {
    return f.map(function (fs, n) {
      var o = L("set." + th.set + "." + (n + 1)), cap = w / (0.56 * fs * u);
      var lines = Math.max(wrapLines(String(o.en), cap), wrapLines(String(o.el), cap));
      return lines * fs * u * LH[n];
    });
  }
  // smaller type until the four texts fit the room (longer texts of the
  // wave 9 sets); sets that fit keep their sizes exactly
  function fitSizes(th, w, u, f, room, minGap) {
    var hs = heights(th, w, u, f);
    for (var n = 0; n < 8; n++) {
      var need = hs.reduce(function (a, b) { return a + b; }, 0) + 3 * minGap;
      if (need <= room) break;
      var k = Math.max(0.7, Math.sqrt(room / need) * 0.98);
      f = f.map(function (x) { return x * k; });
      hs = heights(th, w, u, f);
    }
    return { f: f, hs: hs };
  }
  function stack(t0, hs, room, minGap) {
    var need = hs.reduce(function (a, b) { return a + b; }, 0);
    var gap = Math.max(minGap, Math.min(minGap * 4, (room - need) / 4));
    var y = [t0];
    for (var k = 1; k < hs.length; k++) y.push(y[k - 1] + hs[k - 1] + gap);
    return y;
  }
  // tall (post, story, invitation, poster, flyer): the motif and icon
  // in the top part, the texts under them, in the room that is left
  function tall(th, W, H) {
    var u = Math.min(W, H), r = H / W, sq = r < 1.2;
    var top = H * (r > 1.6 ? 0.14 : sq ? 0.07 : 0.1), c = u * (sq ? 0.3 : 0.42);
    if (th.motif === "meander") { top = Math.max(top, u * 0.15); if (sq) c = u * 0.22; }
    var f = sq ? [0.09, 0.055, 0.036, 0.03] : r > 1.6 ? [0.13, 0.072, 0.048, 0.04] : [0.11, 0.065, 0.042, 0.034];
    var bottom = u * (th.motif === "meander" ? 0.15 : 0.07);
    var t0 = top + c + u * 0.05, fit = fitSizes(th, W * 0.8, u, f, H - t0 - bottom, u * 0.02), hs = fit.hs;
    f = fit.f;
    var y = stack(t0, hs, H - t0 - bottom, u * 0.02);
    return motif(th, W, H, top, c).concat(icon(th, W, top, c)).concat(texts(th, W, W * 0.1, W * 0.8, y, u, f));
  }
  // wide (a card): the icon left, the texts right
  function wide(th, W, H) {
    var u = Math.min(W, H), items = motif(th, W, H, H * 0.12, u * 0.6);
    if (th.motif !== "rings" && th.motif !== "kite") {
      items = items.filter(function (it) { return !(it.k === "shape" && it.fc === th.soft); });
      items.push(sh("circle", W * 0.08, H / 2 - u * 0.3, u * 0.6, u * 0.6, th.soft));
      items.push(ic(th.ico, W * 0.08 + u * 0.12, H / 2 - u * 0.18, u * 0.36, th.accent, { sw: 1.4 }));
    }
    var fit = fitSizes(th, W * 0.52, u, [0.13, 0.075, 0.055, 0.047], H * 0.84 - u * 0.03, u * 0.03), f = fit.f, hs = fit.hs;
    var need = hs.reduce(function (a, b) { return a + b; }, 0) + u * 0.12;
    var y = stack(Math.max(H * 0.08, (H - need) / 2), hs, Math.min(H * 0.84, need), u * 0.03);
    return items.concat(texts(th, W, W * 0.42, W * 0.52, y, u, f, "l"));
  }

  var PRINT = {
    card: { preset: "card-post", w: PW, h: PH, unit: "mm", draw: wide },
    invite: { preset: "invite", w: IW, h: IH, unit: "mm", draw: tall },
    poster: { preset: "poster-a4", w: A4W, h: A4H, unit: "mm", draw: tall },
    flyer: { preset: "flyer-a5", w: A5W, h: A5H, unit: "mm", draw: tall }
  };
  function nameOf(th, kind) {
    var a = L("set." + th.set), b = L("set." + kind), o = {};
    Object.keys(a).forEach(function (lg) { o[lg] = a[lg] + " · " + (b[lg] != null ? b[lg] : b.en); });
    return o;
  }
  function T(th, kind, preset, w, h, unit, draw) {
    var id = "set-" + th.set + "-" + kind, nm = nameOf(th, kind);
    var tpl = { id: id, cat: "sets", set: th.set, preset: preset, en: nm.en, el: nm.el, w: w, h: h, unit: unit,
      tags: L("set." + th.set + ".tags"), pages: [{ bg: th.bg, items: draw(th, w, h) }] };
    if (PACK) tpl[PACK] = nm[PACK];
    return tpl;
  }

  var SETS = [];
  THEMES.forEach(function (th) {
    var p = PRINT[th.print];
    SETS.push(T(th, "post", "ig-post", 1080, 1080, "px", tall));
    SETS.push(T(th, "story", "story", 1080, 1920, "px", tall));
    SETS.push(T(th, th.print, p.preset, p.w, p.h, p.unit, p.draw));
  });

  var cat = L("tcat.sets"), row = ["sets", cat.en, cat.el];
  if (PACK && cat[PACK] != null) row[PACK] = cat[PACK];
  if (!TPL.CATS.some(function (c) { return c[0] === "sets"; })) TPL.CATS.unshift(row);
  SETS.forEach(function (tpl) { TPL.list.push(tpl); });
  TPL.SETS = THEMES.map(function (th) { return th.set; });
  if (typeof module !== "undefined" && module.exports) module.exports = TPL;
})(this);
