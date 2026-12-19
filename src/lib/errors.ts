const messages: [RegExp, string][] = [
  [/Could not find the (?:table|function) ['"]?(?:public\.)?(?:staff_task_|staff_daily_task|ensure_staff_tasks)/i, "Rozana kaam ka data abhi dastiyab nahi. Farm owner se setup check karwa kar dobara koshish karein."],
  [/ANIMAL_IMPORT_NOT_ALLOWED|ANIMAL_IMPORT_UNDO_NOT_ALLOWED/i, "Janwar import ya undo ki ijazat nahi hai. Farm admin se animals.create permission confirm karein."],
  [/ANIMAL_IMPORT_REQUEST_CHANGED/i, "Yeh import request pehle mukhtalif rows ke sath save hui. Naya import shuru karein."],
  [/ANIMAL_IMPORT_TAG_DUPLICATE/i, "File mein tag dobara hai. Har janwar ko alag active tag dein."],
  [/ANIMAL_IMPORT_TAG_EXISTS/i, "Is tag ka active janwar pehle se farm mein hai. Herd refresh karke tag durust karein."],
  [/ANIMAL_IMPORT_ROW_LIMIT|ANIMAL_IMPORT_ROWS_REQUIRED/i, "Import mein 1 se 5,000 tak janwar rows honi chahiye."],
  [/ANIMAL_IMPORT_ROW_INVALID|ANIMAL_IMPORT_VALIDATION_FAILED/i, "Database ne ek row dobara check karke rok di. File row values durust karein, phir naya preview banayein."],
  [/ANIMAL_IMPORT_UNDO_BLOCKED/i, "Is import ke janwar par naya linked record ya profile tabdeeli hai, is liye undo rok diya gaya."],
  [/ANIMAL_IMPORT_UNDO_EXPIRED/i, "Is import ke 24 ghante guzar gaye; ab undo nahi ho sakta."],
  [/ANIMAL_IMPORT_ALREADY_UNDONE/i, "Yeh import pehle hi undo ho chuka hai."],
  [/ANIMAL_IMPORT_RUN_NOT_FOUND/i, "Import history mein yeh run nahi mila. History refresh karein."],
  [/ANIMAL_IMPORT_UNDO_REASON_REQUIRED/i, "Undo ki wajah kam az kam 3 characters mein likhein."],
  [/MASTITIS_NOT_ALLOWED/i, "Mastitis ki private tafseel sirf farm malik dekh sakta hai."],
  [/MASTITIS_REQUEST_CHANGED/i, "Yeh save request pehle mukhtalif details ke sath save hui. History refresh karke dobara dekhein."],
  [/MASTITIS_STALE/i, "Kisi aur ne yeh Mastitis case badla hai. History refresh karke current case chunein."],
  [/MASTITIS_CORRECTION_REASON/i, "Tabdeeli ya void ki wajah kam az kam 3 harf ki likhein."],
  [/MASTITIS_CASE_NOT_FOUND/i, "Mastitis case ab mojood nahi ya pehle hi void ho chuka hai. History refresh karein."],
  [/MASTITIS_DATE_INVALID|MASTITIS_OUTSIDE_STAY/i, "Case ki tareekh aaj ya janwar ke farm par rehne ke dinon ke andar chunein."],
  [/MASTITIS_CLIENT_REQUIRED/i, "Alert yaad rakhne ke liye browser storage ki ijazat dein."],
  [/MASTITIS_ALERT_INVALID/i, "Yeh repeat alert ab mojood nahi. Alerts refresh karein."],
  [/MASTITIS_ANIMAL_REQUIRED/i, "Janwar ka record nahi mila. Profile refresh karein."],
  [/MASTITIS_INVALID/i, "Quarter, CMT, condition, private details aur kharcha dobara check karein."],
  [/REPORT_PERIOD_INVALID/i, "Report ki tareekh, filter ya page number dobara check karein."],
  [
    /TimeoutError|AbortError|timed out|user aborted|operation was aborted/i,
    "Jawab mein dair hui. Pehle history ya stock refresh karke dekhein ke save hua ya nahi; phir zarurat par dobara koshish karein.",
  ],
  [
    /WORKER_DELETE_MONTH_LOCKED/i,
    "Is mulazim ka locked mahina hai; permanently delete nahi ho sakta.",
  ],
  [
    /WORKER_DELETE_CONFIRM_NAME/i,
    "Tasdeeq ke liye mulazim ka bilkul wohi naam likhein.",
  ],
  [
    /WORKER_DELETE_NOT_ALLOWED/i,
    "Mulazim ko permanently delete karne ki ijazat nahi hai.",
  ],
  [
    /WORKER_NOT_FOUND/i,
    "Yeh mulazim ab list mein nahi hai. Page refresh karein.",
  ],
  [
    /WORKER_ID_CARD_UPLOAD|staff-id-cards/i,
    "CNIC tasveer upload nahi hui. JPG/PNG (max 5 MB) check karke dobara try karein.",
  ],
  [
    /SUPER_WORKER_ACCESS_STALE/i,
    "Kisi aur ne ijazat badal di. Page refresh karein.",
  ],
  [
    /SUPER_WORKER_ACCESS_INVALID/i,
    "Super worker ki ijazat mukammal aur sahi honi chahiye. Dobara koshish karein.",
  ],
  [
    /SUPER_WORKER_NOT_ALLOWED/i,
    "Yeh Super worker setting sirf farm malik badal sakta hai.",
  ],
  [
    /SUPER_WORKER_PHONE_TAKEN|team_members_phone_key/i,
    "Yeh phone number pehle se kisi Super worker ka hai.",
  ],
  [
    /SUPER_WORKER_PHONE_REQUIRED/i,
    "Mulazim ka 11 digit Pakistan mobile number save karein.",
  ],
  [
    /SUPER_WORKER_(EXISTS|STAFF_INACTIVE)/i,
    "Is mulazim ko abhi Super worker nahi banaya ja sakta.",
  ],
  [
    /ASSISTANT_LIMIT_REACHED/i,
    "Zyada se zyada 5 active Super workers rakh sakte hain.",
  ],
  [
    /SETTINGS_REQUEST_TIMEOUT/i,
    "Data aane mein dair ho rahi hai. Internet check karke dobara koshish karein.",
  ],
  [
    /REQUEST_TIMEOUT/i,
    "Request mein zyada waqt lag raha hai. Internet check karke dobara koshish karein.",
  ],
  [
    /PIN.*(weak|invalid)|weak.*PIN/i,
    "4 digits ka mazboot PIN likhein; 0000, 1111, 1234 aur 4321 allowed nahi hain.",
  ],
  [
    /PHOTO.*(INVALID|TOO_LARGE)|image.*(too large|invalid)/i,
    "Photo JPEG, PNG ya WebP aur 2 MB ya us se chhoti honi chahiye.",
  ],
  [
    /ANIMAL_FEED_NOT_ALLOWED/i,
    "Sirf farm owner feed ka stock record kar sakta hai.",
  ],
  [
    /ANIMAL_FEED_REQUEST_REQUIRED/i,
    "Feed save request ki shanakht mojood nahi. Dobara form khol kar koshish karein.",
  ],
  [
    /ANIMAL_FEED_REQUEST_CHANGED/i,
    "Feed request pehle mukhtalif details ke sath save hui. Dobara submit se pehle history check karein.",
  ],
  [
    /ANIMAL_FEED_STALE/i,
    "Yeh feed entry pehle hi correct hui. History refresh karke current entry chunein.",
  ],
  [
    /ANIMAL_FEED_ITEM_UNAVAILABLE/i,
    "Active Animal feed & fodder category ka consumable item chunein.",
  ],
  [
    /ANIMAL_FEED_ANIMAL_UNAVAILABLE/i,
    "Janwar ab mojood nahi. Profile reload karein.",
  ],
  [
    /ANIMAL_FEED_OUTSIDE_STAY/i,
    "Feed ki tareekh janwar ke farm par rehne ke dinon ke andar chunein.",
  ],
  [
    /ANIMAL_FEED_INVALID/i,
    "Feed ki tareekh, miqdar, unit aur note dobara check karein.",
  ],
  [
    /ANIMAL_FEED_IMMUTABLE/i,
    "Purani feed entry seedha nahi badal sakte. Durust karein action istemal karein.",
  ],
  [
    /ANIMAL_WEIGHT_HISTORY_APPEND_ONLY/i,
    "Purani wazan entry seedha nahi badal sakte; nayi tareekhwar entry darj karein.",
  ],
  [
    /ANIMAL_WEIGHT_DATE_IN_FUTURE/i,
    "Wazan ki tareekh aaj ya is se pehle chunein.",
  ],
  [
    /ANIMAL_WEIGHT_BEFORE_FARM_ARRIVAL/i,
    "Wazan ki tareekh janwar ke farm aane ya paida hone ke baad chunein.",
  ],
  [
    /ANIMAL_WEIGHT_AFTER_FARM_EXIT/i,
    "Wazan ki tareekh janwar ke farm se jaane ke din ya is se pehle chunein.",
  ],
  [
    /ANIMAL_WEIGHT_ANIMAL_NOT_FOUND/i,
    "Janwar ka record nahi mila. Profile reload karein.",
  ],
  [
    /INVENTORY_NOT_ALLOWED/i,
    "Sirf farm ka maalik ya ijazat yafta user stock badal sakta hai.",
  ],
  [
    /INVENTORY_REQUEST_REQUIRED/i,
    "Save request ki shanakht mojood nahi. Form dobara khol kar koshish karein.",
  ],
  [
    /INVENTORY_REQUEST_CHANGED/i,
    "Is request se mukhtalif details save ho chuki hongi. Dobara koshish se pehle movement record dekhein.",
  ],
  [/INVENTORY_CATEGORY_EXISTS/i, "Is naam ki qism pehle se mojood hai."],
  [
    /INVENTORY_CATEGORY_IN_USE/i,
    "Qism band karne se pehle us ka saman doosri qism mein le jayein ya band karein.",
  ],
  [
    /INVENTORY_CATEGORY_NOT_FOUND/i,
    "Yeh qism ab mojood nahi. List refresh karke doosri chunein.",
  ],
  [/INVENTORY_CATEGORY_INVALID/i, "Qism ka naam aur tafseel check karein."],
  [
    /INVENTORY_STALE/i,
    "Kisi aur ne yeh record badla hai. Refresh karke dobara koshish karein.",
  ],
  [/INVENTORY_ITEM_EXISTS/i, "Is naam ka saman pehle se mojood hai."],
  [/INVENTORY_ITEM_NOT_FOUND/i, "Yeh saman ab mojood nahi."],
  [
    /INVENTORY_ITEM_INVALID/i,
    "Saman ka naam, unit, kam stock ki had aur shuru ka stock check karein.",
  ],
  [/INVENTORY_CATEGORY_UNAVAILABLE/i, "Active qism chunein."],
  [
    /INVENTORY_UNIT_IN_USE/i,
    "Movement record hone ke baad stock ki unit nahi badal sakte.",
  ],
  [
    /INVENTORY_ITEM_STOCK_REMAINS/i,
    "Saman band karne se pehle baqi stock istemal karein ya durust karein.",
  ],
  [
    /INVENTORY_ITEM_UNAVAILABLE/i,
    "Yeh saman band hai ya dastiyab nahi. List refresh karein.",
  ],
  [
    /INVENTORY_UNIT_MISMATCH/i,
    "Yeh unit stock ki unit mein tabdeel nahi ho sakti. Mailti hui unit chunein.",
  ],
  [/INVENTORY_UNIT_INVALID/i, "Dastiyab stock unit chunein."],
  [
    /INVENTORY_QUANTITY_INVALID/i,
    "Zero se zyada miktar, 6 decimal places tak, likhein.",
  ],
  [
    /INVENTORY_PURCHASE_INVALID/i,
    "Khareed ki tareekh, miktar, rate, total, dukandaar aur expiry check karein.",
  ],
  [
    /INVENTORY_ACCOUNT_UNAVAILABLE/i,
    "Khareed ki tareekh par khula aur active Galla account chunein.",
  ],
  [
    /INVENTORY_EXPENSE_CATEGORY_UNAVAILABLE/i,
    "Active farm Kharcha ki qism chunein.",
  ],
  [
    /INVENTORY_NEGATIVE_STOCK|INVENTORY_INSUFFICIENT_STOCK/i,
    "Is movement se stock zero se kam ho jayega. Dastiyab miktar aur tareekh check karein.",
  ],
  [
    /INVENTORY_USAGE_INVALID/i,
    "Stock jari karne ki tareekh, miktar, maqsad aur notes check karein.",
  ],
  [
    /INVENTORY_STAFF_UNAVAILABLE/i,
    "Active mulazim chunein ya Farm ka aam istemal chunein.",
  ],
  [
    /INVENTORY_ADJUSTMENT_INVALID/i,
    "Durustgi ki tareekh, miktar, qism, simt aur lazmi wajah check karein.",
  ],
  [/STAFF_TASK_NOT_ALLOWED/i, "Aap ko is kaam ki ijazat nahi. Super worker sirf apne kaam mukammal kar sakta hai."],
  [/STAFF_TASK_TITLE_INVALID/i, "Kaam ka naam likhein (120 harf tak)."],
  [/STAFF_TASK_CATEGORY_INVALID/i, "Kaam ki category list se chunein."],
  [/STAFF_TASK_TIME_INVALID/i, "Kaam ka sahi waqt chunein."],
  [/STAFF_TASK_DAYS_INVALID/i, "Hafte ka kam az kam aik din chunein."],
  [/STAFF_TASK_START_INVALID/i, "Naya template aaj ya aage ki tareekh se shuru ho sakta hai."],
  [/STAFF_TASK_END_INVALID/i, "Aakhri tareekh shuru ki tareekh se pehle nahi ho sakti."],
  [/STAFF_TASK_INSTRUCTIONS_TOO_LONG/i, "Hidayat 500 harf se chhoti rakhein."],
  [/STAFF_TASK_WORKER_INACTIVE/i, "Yeh worker active nahi (retire ya band). Koi active worker chunein."],
  [/STAFF_TASK_TEMPLATE_LIMIT/i, "200 active templates ki had poori ho gayi. Purane templates band karein."],
  [/STAFF_TASK_STALE/i, "Yeh kaam kisi aur ne abhi badla hai. List taza ho gayi hai — dobara dekh kar karein."],
  [/STAFF_TASK_NOT_FOUND/i, "Yeh kaam ya template nahi mila. Page refresh karein."],
  [/STAFF_TASK_ALREADY_DONE/i, "Yeh kaam pehle hi mukammal ho chuka hai."],
  [/STAFF_TASK_SKIPPED/i, "Yeh kaam skip ho chuka hai. Pehle dobara kholein."],
  [/STAFF_TASK_NOTE_TOO_LONG/i, "Note 500 harf se chhota rakhein."],
  [/STAFF_TASK_NOT_PENDING/i, "Sirf baqi kaam par yeh amal ho sakta hai."],
  [/STAFF_TASK_REASON_REQUIRED/i, "Wajah likhein (kam az kam 3 harf)."],
  [/STAFF_TASK_NOT_CLOSED/i, "Yeh kaam abhi khula hai; dobara kholne ki zaroorat nahi."],
  [/STAFF_TASK_REOPEN_EXPIRED/i, "Sirf aaj ka kaam dobara khul sakta hai. Purana record mehfooz rehta hai."],
  [/STAFF_TASK_WORKER_HAS_TEMPLATES/i, "Is worker ke active rozana kaam hain. Pehle unhein kisi aur ko dein ya band karein."],
  [/STAFF_TASK_HISTORY_IMMUTABLE/i, "Kaam ki history badli ya mitayi nahi ja sakti."],
  [/INVENTORY_COUNT_STALE|INVENTORY_COUNT_LINE_STALE/i, "Ginti ke dauran stock ya item badla hai. Is line ko taza stock se dobara ginein."],
  [/INVENTORY_COUNT_REASON_REQUIRED/i, "Har farq ki kam az kam 3 harf ki wajah likhein; phir ginti review ya post karein."],
  [/INVENTORY_COUNT_RECOUNT_REASON/i, "Dobara ginti ki wajah kam az kam 3 harf mein likhein."],
  [/INVENTORY_COUNT_CANCEL_REASON/i, "Ginti radd karne ki wajah kam az kam 3 harf mein likhein."],
  [/INVENTORY_COUNT_COUNTER_INVALID/i, "Sirf active counter chunein. Page refresh karke team list check karein."],
  [/INVENTORY_COUNT_SCOPE_INVALID/i, "Ginti ka daira badal chuka hai. Active category ya items dobara chunein."],
  [/INVENTORY_COUNT_FOUND_DUPLICATE/i, "Yeh batch is ginti mein pehle se darj hai."],
  [/INVENTORY_COUNT_FOUND_LINE_INVALID/i, "Item, batch code aur expiry date check karein. Expiry ginti ki tareekh se pehle nahi ho sakti."],
  [/INVENTORY_COUNT_WASTAGE_INVALID/i, "Wastage sirf expiry guzar chuke batch par darj ho sakti hai."],
  [/INVENTORY_COUNT_VARIANCE_HIDDEN/i, "Andhi ginti mein counter ko farq ka filter nahi dikhaya jata."],
  [/INVENTORY_COUNT_ALREADY_OPEN|INVENTORY_COUNT_NOT_OPEN/i, "Ek ginti pehle se jaari hai. Use mukammal karein ya radd karein."],
  [/INVENTORY_COUNT_COUNTS_MISSING/i, "Review bhejne se pehle har line ginti zaroor likhein; zero stock ke liye 0 likhein."],
  [/INVENTORY_COUNT_DATE_INVALID/i, "Ginti aaj hi save aur post ho sakti hai. Tareekh badal chuki ho to nayi ginti shuru karein."],
  [/INVENTORY_COUNT_NOT_REVIEW/i, "Pehle ginti ko jaach ke liye bhejein, phir review karein."],
  [/INVENTORY_COUNT_NOT_COUNTING/i, "Yeh ginti ab edit nahi ho sakti. Page refresh karke current status dekhein."],
  [/INVENTORY_COUNT_ALREADY_POSTED/i, "Yeh ginti pehle hi post ho chuki hai; stock history refresh karein."],
  [/INVENTORY_COUNT_PAGE_INVALID/i, "Search ya page filter durust karke dobara koshish karein."],
  [/INVENTORY_COUNT_START_INVALID|INVENTORY_COUNT_POST_INVALID/i, "Ginti ki tareekh, daira ya tasdeeq ki wajah check karein."],
  [/INVENTORY_COUNT_LINE_STALE_VERSION/i, "Kisi aur ne is line ko save kiya. Page refresh karke latest ginti check karein."],
  [/INVENTORY_COUNT_NO_ITEMS/i, "Is daire mein active item nahi. Pehle inventory item add karein."],
  [/INVENTORY_COUNT_LINE_INVALID/i, "Asal miqdar zero ya us se zyada honi chahiye aur 6 decimal places tak ho sakti hai."],
  [/INVENTORY_COUNT_LINE_NOT_FOUND|INVENTORY_COUNT_NOT_FOUND/i, "Yeh ginti ya line ab mojood nahi. Page refresh karke dobara kholein."],
  [/INVENTORY_REQUEST_CHANGED|INVENTORY_REQUEST_REQUIRED/i, "Request dobara submit karne se pehle stock ginti refresh karke check karein."],
  [/INVENTORY_STOCKTAKE_STALE/i, "Ginti ke dauran stock movement ya naya item darj hua. Ginti radd karke taza stock se dobara shuru karein."],
  [/INVENTORY_STOCKTAKE_REASON_REQUIRED/i, "Jis item ki ginti ledger se mukhtalif hai, us ki wajah kam az kam 3 haroof mein likhein."],
  [/INVENTORY_STOCKTAKE_COUNTS_MISSING/i, "Finalize karne se pehle har item ki asal miqdar likhein; zero stock ke liye 0 darj karein."],
  [/INVENTORY_STOCKTAKE_DRAFT_EXISTS/i, "Ek stock ginti pehle se jari hai. Usi ginti ko mukammal ya radd karein."],
  [/INVENTORY_STOCKTAKE_NO_ITEMS/i, "Ginti shuru karne ke liye pehle active inventory items add karein."],
  [/INVENTORY_STOCKTAKE_DATE_INVALID/i, "Stock ginti aaj hi shuru aur finalize karein. Raat badalne par nayi ginti shuru karein."],
  [/INVENTORY_STOCKTAKE_ALREADY_FINALIZED/i, "Yeh stock ginti pehle hi finalize ho chuki hai; stock history refresh karein."],
  [/INVENTORY_STOCKTAKE_NOT_DRAFT/i, "Yeh ginti ab edit nahi ho sakti. Page refresh karke us ka current status dekhein."],
  [/INVENTORY_STOCKTAKE_LINE_INVALID|INVENTORY_STOCKTAKE_NOT_FOUND/i, "Yeh ginti ya item ab dastiyab nahi. Page refresh karke dobara koshish karein."],
  [/INVENTORY_STOCKTAKE_COUNTS_INVALID|INVENTORY_STOCKTAKE_PAGE_INVALID/i, "Ginti ki miqdar ya list ko check karke dobara save karein."],
  [/INVENTORY_STOCKTAKE_PRINT_LIMIT/i, "Is ginti mein bohat zyada items hain. PDF ki bajaye screen se safha-ba-safha dekhein."],
  [/INVENTORY_LOT_EXPIRED/i, "Yeh batch chuni hui tareekh tak miyaad guzar chuka tha. Qabil-e-istemaal batch chunein ya wastage darj karein."],
  [/INVENTORY_LOT_NOT_RECEIVED/i, "Yeh batch is movement ki tareekh tak receive nahi hua tha. Tareekh ya batch durust karein."],
  [/INVENTORY_LOT_INSUFFICIENT|INVENTORY_LOT_HISTORICAL_NEGATIVE/i, "Is batch mein itna stock nahi bacha. Miqdar kam karein ya doosra batch chunein."],
  [/INVENTORY_LOT_ASSIGNMENT_INVALID/i, "Batch code, miqdar aur expiry tareekh check karein. Expiry, receive tareekh se pehle nahi ho sakti."],
  [/INVENTORY_LEGACY_LOT_UNAVAILABLE/i, "Purana stock batch ke sath link nahi ho saka; refresh karke baqi stock dekhein."],
  [/INVENTORY_LOT_SELECTION_INVALID/i, "Batch selection badal chuki hai. Stock refresh karke dobara chunein."],
  [/INVENTORY_FEED_LOT_RESTORE_FAILED/i, "Feed correction ke dauran purane batches restore nahi ho sake. Stock history refresh karke madad lein."],
  [/INVENTORY_ALERT_ACK_INVALID/i, "Alert parhne ki request valid nahi. Alerts dobara khol kar koshish karein."],
  [/INVENTORY_LOT_IMMUTABLE/i, "Batch history ko seedha nahi badal sakte; audited stock movement darj karein."],
  [/INVENTORY_DATE_INVALID/i, "Aaj ya is se pehle ki tareekh chunein."],
  [
    /INVENTORY_HISTORY_PERIOD_INVALID/i,
    "Aisi tareekh chunein jo aaj ya is se pehle ho aur 10 saal ki muddat ke andar ho.",
  ],
  [
    /INVENTORY_MOVEMENT_IMMUTABLE/i,
    "Purani movement nahi badal sakte. Tareekh aur wajah ke sath nayi durustgi darj karein.",
  ],
  [
    /SUBSCRIPTION_EXPIRED/i,
    "Saalana fee ki muddat khatam hai. Abhi sirf data dekh sakte hain.",
  ],
  [
    /Is phone number ke saath assistant pehle se maujood hai/i,
    "Is phone number ke saath assistant pehle se maujood hai.",
  ],
  [
    /EXPENSE_USE_CORRECTION/i,
    "Kharcha badalne ke liye Durust karein istemal karein.",
  ],
  [
    /EXPENSE_LINK_IMMUTABLE/i,
    "Tankhwah, sehat ya stock ki khareed se jura kharcha seedha nahi badal sakte.",
  ],
  [
    /EXPENSE_STALE|EXPENSE_REQUEST_CHANGED/i,
    "Kharcha badal chuka hai. Page dobara khol kar entry check karein.",
  ],
  [
    /EXPENSE_CORRECTION_INVALID/i,
    "Kharcha ki tareekh, raqam, category aur wajah dobara check karein.",
  ],
  [
    /INCOME_ACCOUNT_UNAVAILABLE/i,
    "Aamdani ki tareekh par khula aur active account chunein.",
  ],
  [/INCOME_KIND_INVALID/i, "Aamdani ki qism dobara chunein."],
  [
    /CUSTOMER_REQUEST_CHANGED/i,
    "Customer ki entry badli hai. Form dobara check karein.",
  ],
  [
    /CUSTOMER_CLOSE_USE_FINALIZE/i,
    "Khata band karne ke liye aakhri hisaab wala form istemal karein.",
  ],
  [
    /CUSTOMER_REOPEN_USE_RPC|CUSTOMER_ALREADY_CLOSED/i,
    "Khata ka record badal gaya hai. Page dobara kholein.",
  ],
  [
    /CUSTOMER_CLOSED_MILK_ALLOCATION/i,
    "Khata band hai. Purani delivery mehfooz hai; tabdeeli se pehle Khata dobara Chalu karein.",
  ],
  [
    /CLOSURE_SETTLEMENT_IMMUTABLE/i,
    "Band Khata ka aakhri settlement badalne se pehle Khata dobara Chalu karein.",
  ],
  [/CLOSURE_INVALID/i, "Khata band ki tareekh aur wajah dobara check karein."],
  [
    /CLOSURE_ACTION_INVALID/i,
    "Aakhri raqam aur chuna hua tareeqa mail nahi khata.",
  ],
  [
    /CLOSURE_ACCOUNT_REQUIRED/i,
    "Wusooli ya advance wapas karne ke liye active account aur tareeqa chunein.",
  ],
  [
    /Supabase URL aur publishable key set nahi hain/i,
    "App ka data rabta set nahi. Farm admin se rabta karein.",
  ],
  [
    /REPORT_PERIOD_TOO_LONG/i,
    "Report aik dafa mein das saal tak dekh sakte hain. Chhoti tareekh chunein.",
  ],
  [
    /CUSTOMER_PERIOD_BEFORE_OPENING_DATE/i,
    "Khata shuru hone se pehle ki tareekh par hisaab mojood nahi. Opening date ya us ke baad ki tareekh chunein.",
  ],
  [
    /REPORT_PERIOD_INVALID/i,
    "Shuru aur aakhir ki tareekh dobara check karein.",
  ],
  [/MONTH_LOCKED/i, "Yeh maheena band hai. Settings mein ja kar kholein."],
  [/COUNT_REASON_REQUIRED/i, "Cash ginti mein farq ho to us ki wajah likhein."],
  [/GALLA_DATE_INVALID/i, "Aaj ya guzri hui tareekh chunein."],
  [/FARM_GALLA_REQUIRED/i, "Settings mein Farm Galla account check karein."],
  [
    /OWNER_TRANSFER_PAGE_INVALID/i,
    "Report ke safhay ki maloomat dobara check karein.",
  ],
  [
    /TRANSFER_ACTOR_IMMUTABLE/i,
    "Purani transfer entry ka darj karne wala user nahi badal sakta.",
  ],
  [
    /MONTH_FORBIDDEN/i,
    "Sirf farm ka maalik maheena band ya dobara khol sakta hai.",
  ],
  [/MONTH_INVALID/i, "Sirf guzra hua poora maheena band karein."],
  [
    /MONTH_REASON_REQUIRED/i,
    "Band karne ya dobara kholne ki wajah 5 se 500 harf tak likhein.",
  ],
  [
    /MILK_STALE/i,
    "Doodh ki is shift ka record badal chuka hai. Page reload karke nayi entry dekhein.",
  ],
  [
    /MILK_QUALITY_INVALID/i,
    "Fat, SNF, LR aur temperature ki reading dobara check karein.",
  ],
  [
    /MILK_WITHDRAWAL_ALLOCATION_BLOCKED|MILK_WITHDRAWAL_ALLOCATION_CONFLICT/i,
    "Is doodh par milk hold hai. Hold ke litres ko sale se alag rakhein.",
  ],
  [
    /MILK_WITHDRAWAL_HOLD_MISMATCH/i,
    "Milk hold ka stock record match nahi hua. Page refresh karke dobara koshish karein.",
  ],
  [
    /MILK_WITHDRAWAL_ANIMAL_ENTRY_REQUIRED/i,
    "Withdrawal par janwar ki litres darj karein; agar doodh nahi nikla to 0 likhein.",
  ],
  [
    /MILK_WITHDRAWAL_DATES_INVALID/i,
    "Milk hold ki tareekhein check karein: shuru health entry se pehle ya aaj se aage nahi, aur aakhri din shuru se pehle nahi ho sakta.",
  ],
  [
    /MILK_WITHDRAWAL_CORRECTION_REASON/i,
    "Hold ki tabdeeli ya band karne ki wajah kam az kam 3 harf likhein.",
  ],
  [
    /MILK_WITHDRAWAL_STALE/i,
    "Kisi ne withdrawal period badal diya. Page refresh karke current record dekhein.",
  ],
  [
    /KHATA_ADVANCE_CHANGED/i,
    "Customer ka advance badal gaya hai. Khata refresh karke dobara koshish karein.",
  ],
  [/KHATA_SALE_CUSTOMER/i, "Is tareekh ke liye chalu Khata customer chunein."],
  [
    /KHATA_SALE_RATE/i,
    "Is shift mein customer ki pehli sale ka rate istemal karein.",
  ],
  [
    /KHATA_SALE_INVALID|KHATA_SALE_ID_REUSED/i,
    "Doodh, raqam aur wusooli ki tareekh dobara check karein.",
  ],
  [
    /PAYMENT_ACCOUNT_REQUIRED/i,
    "Wusooli ke liye chalu cash ya bank account chunein.",
  ],
  [
    /CASH_SALE_STALE/i,
    "Cash sale kisi aur session mein badal chuki hai. Page dobara khol kar nayi entry dekhein.",
  ],
  [
    /CASH_SALE_NOT_FOUND|CASH_SALE_NOT_CASH/i,
    "Yeh cash sale ab nahi milti. Page dobara kholein.",
  ],
  [
    /CASH_SALE_ACCOUNT_INVALID/i,
    "Sale ki tareekh par khula hua active account chunein.",
  ],
  [
    /CASH_SALE_PAYMENT_MISSING/i,
    "Cash sale ki linked wasooli nahi mili. Farm admin se rabta karein.",
  ],
  [
    /CASH_SALE_AMOUNT_INVALID|CASH_SALE_EDIT_INVALID/i,
    "Litres, rate, amount aur wajah ki details dobara check karein.",
  ],
  [
    /MILK_DISTRIBUTION_EXCEEDS_PRODUCTION/i,
    "Sales, free milk, istemal aur waste ka total niklay huay doodh se zyada hai.",
  ],
  [
    /MILK_DISTRIBUTION_EXCEEDS_AVAILABLE/i,
    "Sales, istemal aur waste ka total baqi available doodh se zyada hai.",
  ],
  [
    /MILK_DISPOSITION_SHIFT_INVALID|MILK_DISPOSITION_INVALID/i,
    "Free milk, istemal ya waste ki details dobara check karein.",
  ],
  [
    /MILK_DISTRIBUTION_SUMMARY_MISSING/i,
    "Rozana doodh ka khulasa nahi mila. Page dobara kholein.",
  ],
  [
    /MILK_WASTE_EXCEEDS_AVAILABLE/i,
    "Zaya doodh ki miktar baqi available doodh se zyada nahi ho sakti.",
  ],
  [
    /MILK_WASTE_REASON_REQUIRED/i,
    "Zaya doodh ki kam az kam 3 harf ki wajah likhein.",
  ],
  [
    /MILK_WASTE_DATE_IMMUTABLE/i,
    "Purani entry ki tareekh nahi badal sakte; asal din ka record edit karein.",
  ],
  [
    /MILK_WASTE_INVALID/i,
    "Doodh zaya hone ki tareekh aur miktar dobara check karein.",
  ],
  [/ANIMAL_NOT_FOUND/i, "Chuna hua janwar ab nahi milta. Dobara chunein."],
  [
    /NOON_SHIFT_OFF/i,
    "Is tareekh par dopehr ka doodh band hai. Settings mein rule dekhein.",
  ],
  [
    /MILK_INVALID/i,
    "Doodh ki miktar, customer, janwar aur tareekh dobara check karein.",
  ],
  [/EXPENSE_BEFORE_ACCOUNT/i, "Account khulne ke baad ki tareekh chunein."],
  [/ACCOUNT_INACTIVE/i, "Active account chunein."],
  [/CATEGORY_INACTIVE/i, "Active kharcha category chunein."],
  [
    /SALARY_OVERPAID/i,
    "Baqi tankhwah se zyada raqam hai. Page dobara load karein.",
  ],
  [
    /SALARY_BELOW_PAID/i,
    "Tay shuda tankhwah ada shuda raqam se kam nahi ho sakti.",
  ],
  [
    /SALARY_PERIOD_PAID/i,
    "Adaigi ke baad tay shuda tankhwah nahi badal sakte. Correction ke liye alag record chahiye.",
  ],
  [
    /SALARY_PAYMENT_IMMUTABLE/i,
    "Tankhwah ki adaigi seedha nahi badal sakte. Correction ke liye alag record chahiye.",
  ],
  [
    /SALARY_CATEGORY_FIXED/i,
    "Purani entries wali category ki salary qism nahi badal sakte.",
  ],
  [
    /SALARY_FUTURE_MONTH|SALARY_ADVANCE_NOT_ENABLED/i,
    "Aane wale mahine ki tankhwah abhi ada nahi kar sakte.",
  ],
  [
    /SALARY_LINK_REQUIRED|SALARY_STAFF_MISMATCH|SALARY_CATEGORY_REQUIRED/i,
    "Mulazim aur tankhwah ka maheena dobara chunein.",
  ],
  [
    /SALARY_PERIOD_STALE|STAFF_STALE/i,
    "Mulazim ya tankhwah ka record badal chuka hai. Page dobara load karein.",
  ],
  [
    /salary_periods_staff_id_salary_month_key/i,
    "Is mulazim ki is mahine ki tankhwah pehle se tay hai.",
  ],
  [/FUTURE_DATE/i, "Aaj se aage ki tareekh nahi ho sakti."],
  [/RATE_MISSING/i, "Is customer ka rate set nahi. Pehle rate likhein."],
  [/COMPANY_RATE_MISSING/i, "Company delivery se pehle us tareekh ka rate schedule karein."],
  [/COMPANY_RATE_BAND_OVERLAP/i, "Ek quality metric ke ranges overlap nahi kar sakte."],
  [/COMPANY_RATE_BAND_PRECISION/i, "Quality values aur rate adjustment do decimal tak likhein."],
  [/COMPANY_RATE_MONTH_LOCKED|COMPANY_REPRICE_MONTH_LOCKED/i, "Band mahine ka company rate ya delivery nahi badal sakte."],
  [/COMPANY_RATE_BAND_IDENTITY_IMMUTABLE|COMPANY_RATE_ALREADY_USED|RATE_ALREADY_USED/i, "Saved delivery is rate chart par depend karti hai; tareekh ya purani bands yahan se nahi badal sakte."],
  [/COMPANY_RATE_NOT_FOUND|COMPANY_RATE_CUSTOMER_INVALID/i, "Company customer ya rate schedule nahi mila. Page refresh karke dobara dekhein."],
  [/COMPANY_RATE_(INVALID|DATE_INVALID|RESULT_INVALID)|COMPANY_RATE_BAND_INVALID|COMPANY_RATE_SAVE_RESULT_INVALID/i, "Company rate, tareekh aur quality bands dobara check karein."],
  [/COMPANY_REPRICE_INPUT_INVALID/i, "Tareekhon ki range aur wajah (kam az kam 3 harf) durust likhein."],
  [/COMPANY_REPRICE_SETTLED_BILL/i, "Is range mein settled company parchi hai; us delivery ka rate nahi badal sakte."],
  [/COMPANY_STATEMENT_RANGE_INVALID/i, "Company report ki tareekh durust chunein."],
  [/COMPANY_STATEMENT_TOO_LARGE/i, "Is muddat mein 5,000 se zyada deliveries hain. Chhoti tareekh range chunein."],
  [/COMPANY_BILL_NOT_FOUND/i, "Company bill nahi mila. Page refresh karke dobara dekhein."],
  [/COMPANY_BILL_NOT_SETTLEABLE/i, "Yeh bill zero amount ya ghalat company ki wajah se settle nahi ho sakta."],
  [/COMPANY_BILL_PAYMENT_DATE_INVALID/i, "Wusooli ki tareekh bill khatam hone ke baad aur aaj tak honi chahiye."],
  [/COMPANY_BILL_ACCOUNT_INVALID/i, "Is tareekh ke liye active cash ya bank account chunein."],
  [/COMPANY_BILL_EXCEEDS_BALANCE/i, "Is company bill ka itna baqaya nahi bacha. Balance aur pehli wusooli check karein."],
  [/COMPANY_BILL_PAYMENT_INVALID/i, "Company payment ko bill ki poori raqam ke sath settle karein."],
  [/COMPANY_BILL_PAYMENT_IMMUTABLE/i, "Settled bill ki payment seedha nahi badal sakte; audit wajah ke sath radd karke dobara settle karein."],
  [/COMPANY_BILL_SETTLED_IMMUTABLE/i, "Settled company bill badla nahi ja sakta. Pehle linked payment audit ke sath radd karein."],
  [
    /RATE_ALREADY_USED/i,
    "Is tareekh ke baad doodh ki entries save ho chuki hain. Unki rate history nahi badal sakte; aaj ke baad ki nayi tareekh chunein.",
  ],
  [
    /RATE_BEFORE_CUSTOMER_OPENING/i,
    "Rate customer ki opening date se pehle nahi ho sakta.",
  ],
  [/RATE_TOO_FAR_AHEAD/i, "Rate aik saal se aage schedule nahi ho sakta."],
  [
    /RATE_KIND_NOT_CHARGEABLE/i,
    "Muft aur company customer ka litre rate nahi hota.",
  ],
  [
    /RATE_IDENTITY_IMMUTABLE|RATE_HISTORY_IMMUTABLE/i,
    "Purani rate ki tareekh ya customer seedha nahi badal sakte.",
  ],
  [
    /CUSTOMER_BEFORE_OPENING/i,
    "Entry customer ki opening date se pehle nahi ho sakti.",
  ],
  [
    /CUSTOMER_FUTURE_OPENING/i,
    "Customer ki opening date aaj se aage nahi ho sakti.",
  ],
  [
    /CUSTOMER_OPENING_IN_USE/i,
    "Opening date purani entries se judi hai; usay seedha nahi badal sakte.",
  ],
  [
    /CUSTOMER_KIND_IMMUTABLE/i,
    "Customer ki qism banane ke baad seedha nahi badal sakte.",
  ],
  [
    /CUSTOMER_BALANCE_IN_USE/i,
    "Opening balance doodh ya paison ki entries ke baad seedha nahi badal sakte.",
  ],
  [/CUSTOMER_FREE_REASON/i, "Muft doodh ki wajah chunein."],
  [/FREE_CUSTOMER/i, "Muft doodh wale se wusooli nahi hoti."],
  [/BILL_OVERLAP/i, "In tareekhon ki parchi pehle se likhi hai."],
  [/NOT_COMPANY/i, "Parchi sirf company ki hoti hai."],
  [/ANIMAL_NOT_MILKING/i, "Yeh janwar doodh nahi deta."],
  [/NO_FARM_CASH/i, "Farm galla account nahi bana. Settings dekhein."],
  [/STALE/i, "Kisi aur ne yeh entry badal di hai. Reload karein."],
  [
    /PGRST116|result contains 0 rows/i,
    "Yeh entry ab nahi milti. Reload karein.",
  ],
  [
    /customer_rates_customer_id_effective_from_key/i,
    "Is tareekh ka rate pehle se hai, usay edit karein.",
  ],
  [
    /insem_dates_after_service/i,
    "Yeh tareekh tukhm-rezi se pehle nahi ho sakti.",
  ],
  [
    /insem_dry_after_service/i,
    "Khushk hone ki tareekh tukhm-rezi se pehle nahi ho sakti.",
  ],
  [
    /BREEDING_NOT_OPEN/i,
    "Yeh nasl kashi band ho chuki hai. Page dobara kholein.",
  ],
  [
    /CALVING_REQUEST_CHANGED/i,
    "Paidaish shayad save ho chuki hai. Page reload karke record dekhein; dobarah save na karein.",
  ],
  [
    /CALVING_INVALID_CHILD|CALVING_INVALID/i,
    "Bachay ki jins, tag, wazan aur paidaish ki tareekh dobara check karein.",
  ],
  [
    /CALVING_OUTSIDE_FARM_DATES/i,
    "Paidaish farm mein maa ke rehne ke waqt ki honi chahiye.",
  ],
  [
    /CALF_BIRTH_IMMUTABLE|CALVING_OFFSPRING_IMMUTABLE/i,
    "Paidaish se juri tareekh ya maa seedha nahi badal sakte.",
  ],
  [
    /CALVING_BEFORE_SERVICE/i,
    "Bachay ki paidaish tukhm-rezi se pehle nahi ho sakti.",
  ],
  [/ANIMAL_NOT_ACTIVE/i, "Yeh janwar ab active nahi hai."],
  [
    /BREEDING_STALE/i,
    "Nasl kashi ka record badal chuka hai. Form dobara kholein.",
  ],
  [
    /BREEDING_REQUIRES_FEMALE/i,
    "Nasl kashi aur paidaish sirf mada janwar ke liye darj hoti hain.",
  ],
  [
    /BREEDING_FUTURE_DATE|CALVING_FUTURE_DATE/i,
    "Asal entry ki tareekh aaj se aage nahi ho sakti.",
  ],
  [
    /BREEDING_OUTSIDE_LIFETIME/i,
    "Tareekh janwar ke farm par rehne ke waqt mein honi chahiye.",
  ],
  [
    /CALVING_INSEMINATION_MISMATCH/i,
    "Yeh paidaish is janwar ki tukhm rezi se mail nahi khati.",
  ],
  [/animals_exit_ok/i, "Janwar ke ikhtitam ki tareekh likhein."],
  [
    /EXIT_BEFORE_ACTIVITY/i,
    "Is tareekh ke baad janwar ki entry mojood hai. Baad ki tareekh chunein.",
  ],
  [
    /ANIMAL_HISTORY_SEX/i,
    "Is janwar ka doodh ya breeding record hai. Jins male nahi kar sakte.",
  ],
  [
    /ANIMAL_BIRTH_AFTER_ACTIVITY/i,
    "Paidaish ki tareekh purani entries se baad ki hai.",
  ],
  [/ANIMAL_ARRIVAL_REQUIRED/i, "Janwar ke farm mein aane ki tareekh likhein."],
  [
    /ANIMAL_BIRTH_ARRIVAL/i,
    "Farm par paida janwar ki paidaish aur aane ki tareekh aik honi chahiye.",
  ],
  [
    /ANIMAL_ESTIMATE_NEEDS_ARRIVAL/i,
    "Taqreebi umar ke liye farm mein aane ki tareekh likhein.",
  ],
  [
    /ANIMAL_ARRIVAL_AFTER_ACTIVITY/i,
    "Aane ki tareekh purani entries se baad ki hai.",
  ],
  [
    /ANIMAL_BEFORE_ARRIVAL|ANIMAL_OUTSIDE_FARM_DATES/i,
    "Entry ki tareekh janwar ke farm par rehne ke waqt mein honi chahiye.",
  ],
  [
    /animals_estimated_age_range|animals_age_evidence_exclusive/i,
    "Umar ki tareekh ya taqreebi umar sahi likhein; dono aik saath nahi.",
  ],
  [
    /animals_arrival_after_birth|animals_arrival_before_exit/i,
    "Farm mein aane ki tareekh paidaish aur ikhtitam ke darmiyan honi chahiye.",
  ],
  [/ANIMAL_STALE/i, "Janwar ka record badal chuka hai. Form dobara kholein."],
  [
    /ANIMAL_EXIT_USE_RPC|ANIMAL_SALE_USE_RPC/i,
    "Farokht ya ikhtitam janwar ke form se darj karein.",
  ],
  [
    /ANIMAL_EXIT_IMMUTABLE|ANIMAL_SALE_IMMUTABLE/i,
    "Janwar ka ikhtitam aur farokht ki raqam seedha nahi badal sakte.",
  ],
  [
    /ANIMAL_SALE_ACCOUNT_UNAVAILABLE/i,
    "Farokht ki tareekh par khula aur active account chunein.",
  ],
  [
    /Invalid animal exit/i,
    "Janwar ke ikhtitam ki tareekh, wajah, raqam aur account dobara check karein.",
  ],
  [
    /Active animal not found or exit date precedes arrival\/birth/i,
    "Janwar active nahi ya tareekh farm mein aane se pehle hai.",
  ],
  [/payment_needs_account/i, "Paise kahan gaye aur kaise mile, dono likhein."],
  [/animals_active_tag_uq/i, "Is tag ka janwar pehle se hai."],
  [
    /insem_one_open_per_animal/i,
    "Is janwar ki tukhm-rezi pehle se khuli hai. Pehle nateeja likhein.",
  ],
  [
    /project is paused|database.*paused|service unavailable/i,
    "Farm ka data abhi dastiyab nahi. Farm admin se rabta karein.",
  ],
  [
    /duplicate key|unique constraint/i,
    "Yeh entry pehle se hai. Purani entry edit karein.",
  ],
  [/foreign key|23503/i, "Yeh mita nahi sakte, is se juri entries hain."],
  [
    /failed to fetch|networkerror|network request failed|fetch failed|offline/i,
    "Internet nahi chal raha. Entry save nahi hui, dobara koshish karein.",
  ],
  [
    /AUTH_SIGNOUT_TIMEOUT/i,
    "Bahar nikalne mein dair ho rahi hai. Internet check karke dobara koshish karein.",
  ],
  [
    /AUTH_SIGNOUT_FAILED/i,
    "Bahar nikalne ki darkhwast server tak nahi pohanchi. Internet check karke dobara koshish karein.",
  ],
  [
    /SETTINGS_WRITE_TIMEOUT/i,
    "Server ka jawab der se aaya. Fehrist refresh karke pehle check karein ke save hua ya nahi.",
  ],
  [
    /timed? ?out|timeout/i,
    "Data aane mein dair ho rahi hai. Internet check karke dobara koshish karein.",
  ],
  [/jwt expired|invalid jwt|401|session.*expired/i, "Dobara login karein."],
  [
    /invalid login credentials|invalid credentials/i,
    "Email ya password ghalat hai.",
  ],
  [
    /weak_password|password should be at least|password.*too short/i,
    "Mazboot password likhein; kam az kam 8 characters rakhein.",
  ],
  [/same_password/i, "Naya password purane password se mukhtalif rakhein."],
  [
    /otp_expired|email link is invalid|link.*expired/i,
    "Email ka link expire ho gaya. Farm admin se naya link mangain.",
  ],
  [
    /email_address_not_authorized/i,
    "Is email par reset link nahi bhej sakte. Farm admin se email bhejne ki setting check karwayein.",
  ],
  [/rate limit|too many requests/i, "Thori der baad koshish karein."],
];

const logged = new WeakSet<object>();

export function friendlyError(error: unknown): string {
  const code = error && typeof error === "object" ? String((error as Record<string, unknown>).message ?? "") : String(error);
  const cashErrors: Record<string, string> = {
    NOT_ALLOWED: "Is sale ki ijazat nahi hai.",
    LITRES_INVALID: "Litre zero se zyada aur 2 decimal tak likhein.",
    RATE_INVALID: "Sahi rate 2 decimal tak likhein.",
    AMOUNT_INVALID: "Sahi total amount likhein.",
    ACCOUNT_INVALID: "Paisa kis chalu account mein aaya? Chunein.",
    DATE_INVALID: "Sale ki tareekh check karein.",
    SHIFT_INVALID: "Sahi shift chunein.",
    NOTE_TOO_LONG: "Note 200 harf tak likhein.",
    REQUEST_REUSED: "Yeh sale pehle mukhtalif details ke saath bheji gayi. Details check karein.",
    NOT_FOUND: "Sale nahi mili. Dobara load karein.",
    STALE: "Sale badal chuki hai. Dobara load karein.",
    ALREADY_VOIDED: "Yeh sale pehle radd ho chuki hai.",
    REASON_REQUIRED: "Radd karne ki wajah kam az kam 3 harf likhein.",
    SHIFT_NOT_SAVED: "Pehle is shift ki production save karein (doodh na ho to 0 likhein), phir naqd sale darj karein.",
    IMMUTABLE: "Save hui sale badli ya mitayi nahi ja sakti. Ghalti ho to Radd karein aur nayi sale darj karein.",
  };
  const cashCode = code.match(/MILK_CASH_SALE_([A-Z_]+)/)?.[1];
  if (cashCode === "EXCEEDS_AVAILABLE") {
    const left = Number((error as { details?: unknown } | null)?.details);
    return Number.isFinite(left) ? `Sirf ${left.toFixed(2)} L bacha hai. Kam litre likhein ya pehle production darj karein.` : "Itna doodh is shift mein nahi bacha. Kam litre likhein.";
  }
  if (cashCode && cashErrors[cashCode]) return cashErrors[cashCode];
  if (error instanceof RangeError) return error.message;
  const item =
    error && typeof error === "object"
      ? (error as Record<string, unknown>)
      : null;
  const raw = [
    item?.code,
    item?.message,
    item?.details,
    item?.hint,
    item?.status,
    typeof error === "string" ? error : "",
  ]
    .filter((part) => part != null)
    .join(" ");
  for (const [pattern, message] of messages)
    if (pattern.test(raw)) return message;
  if (item && !logged.has(item)) {
    console.error("Unexpected farm error", error);
    logged.add(item);
  }
  return "Kuch ghalat ho gaya. Dobara koshish karein.";
}
