import { MAX_PHOTO_SIZE_MB } from "./animal-photo-policy.mjs";

export const words = {
  list: ["Animal List", "جانوروں کی فہرست"], dashboard: ["Weight Dashboard", "وزن کا ڈیش بورڈ"], addWeight: ["Add Weight", "وزن درج کریں"],
  search: ["Search by tag number", "ٹیگ نمبر سے تلاش کریں"], tag: ["Tag number", "ٹیگ نمبر"], age: ["Age", "عمر"], weight: ["Weight", "وزن"],
  shortTag: ["Tag", "ٹیگ"], optionalWeight: ["Weight (kg), optional", "وزن (کلو)، اختیاری"],
  sort: ["Sorted by", "ترتیب"], filter: ["Filter", "فلٹر"], add: ["Add Animal", "جانور شامل کریں"], all: ["All", "تمام"],
  breeder: ["Breeder", "بریڈر"], pregnant: ["Pregnant", "گابھن"], dry: ["Dry", "خشک"], milking: ["Milking", "دودھ دینے والی"],
  pre_milk: ["Pre-Milk", "پری ملک"], calf: ["Calf", "بچھڑا"], other: ["Other", "دیگر"], male: ["Male", "نر"], female: ["Female", "مادہ"],
  cow: ["Cow", "گائے"], buffalo: ["Buffalo", "بھینس"], byType: ["Animals by Type", "قسم کے لحاظ سے جانور"], byStatus: ["Animals by Status", "حالت کے لحاظ سے جانور"],
  options: ["Animal Filter Options", "جانوروں کے فلٹر"], min: ["Min age (months)", "کم از کم عمر (ماہ)"], max: ["Max age (months)", "زیادہ سے زیادہ عمر (ماہ)"],
  status: ["Current status", "موجودہ حالت"], type: ["Type", "قسم"], close: ["Close", "بند کریں"], reset: ["Reset", "صاف کریں"],
  apply: ["Apply Filters", "فلٹر لگائیں"], gender: ["Gender", "جنس"], select: ["Select", "منتخب کریں"], birth: ["Date of birth, optional", "تاریخ پیدائش، اختیاری"],
  save: ["Save animal", "جانور محفوظ کریں"], saved: ["Animal saved.", "جانور محفوظ ہو گیا۔"], saving: ["Saving…", "محفوظ ہو رہا ہے…"],
  missing: ["Enter a tag number.", "ٹیگ نمبر درج کریں۔"], duplicate: ["That tag number is already in use.", "یہ ٹیگ نمبر پہلے سے استعمال میں ہے۔"],
  empty: ["No animals match.", "کوئی جانور نہیں ملا۔"], loading: ["Loading…", "لوڈ ہو رہا ہے…"], retry: ["Retry", "دوبارہ کوشش کریں"],
  animals: ["Animals", "جانور"], average: ["Average weight", "اوسط وزن"], gained: ["Gained since last weigh-in", "آخری وزن کے بعد تبدیلی"],
  lost: ["Lost weight", "وزن کم ہوا"], allAnimals: ["All animals", "تمام جانور"], animal: ["Animal", "جانور"],
  date: ["Date weighed", "وزن کی تاریخ"], change: ["Change", "تبدیلی"], trend: ["Trend", "رجحان"], history: ["Weight history", "وزن کی تاریخچہ"],
  searchMore: ["More animals match. Add more tag digits to narrow the results.", "مزید جانور ملے ہیں۔ نتائج محدود کرنے کے لیے ٹیگ کے مزید ہندسے لکھیں۔"],
  photo: ["Photo", "تصویر"], removePhoto: ["Remove photo", "تصویر ہٹائیں"],
  photoTypes: ["JPG, PNG, WEBP, GIF, BMP, HEIC", "JPG، PNG، WEBP، GIF، BMP، HEIC"],
  photoTooLarge: [`Photo is too large. Maximum size is ${MAX_PHOTO_SIZE_MB} MB.`, `تصویر بہت بڑی ہے۔ زیادہ سے زیادہ سائز ${MAX_PHOTO_SIZE_MB} ایم بی ہے۔`],
  photoUnsupported: ["Unsupported file. Choose JPG, PNG, WEBP, GIF, BMP or HEIC.", "غیر معاون فائل۔ JPG، PNG، WEBP، GIF، BMP یا HEIC تصویر منتخب کریں۔"],
  photoFailed: ["Animal saved. Retry the photo upload or close this form.", "جانور محفوظ ہو گیا۔ تصویر دوبارہ اپ لوڈ کریں یا فارم بند کریں۔"],
  uploading: ["Uploading photo…", "تصویر اپ لوڈ ہو رہی ہے…"],
  note: ["Note (optional)", "نوٹ (اختیاری)"], saveWeight: ["Save weight", "وزن محفوظ کریں"], last: ["Last weight", "آخری وزن"],
  weightSaved: ["Weight saved.", "وزن محفوظ ہو گیا۔"], pages: ["Pages", "صفحات"], previous: ["Previous", "پچھلا"], next: ["Next", "اگلا"],
} as const;
export type Word = keyof typeof words;
export type Translate = (key: Word) => string;
