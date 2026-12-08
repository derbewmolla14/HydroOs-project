import { Languages } from "lucide-react";
import { AdminLayout } from "../layouts/AdminLayout";
import { useLanguage } from "../i18n/LanguageContext";

export function LanguageSettingsPage() {
  const { language, setLanguage } = useLanguage();
  const amharic = language === "am";
  return (
    <AdminLayout title={amharic ? "የቋንቋ ቅንብሮች" : "Language Settings"}>
      <section className="module-page">
        <div className="module-header">
          <div>
            <p className="dashboard-kicker"><Languages size={16}/> {amharic ? "የመለያ ምርጫ" : "Personal preference"}</p>
            <h1>{amharic ? "የመተግበሪያ ቋንቋ" : "Application language"}</h1>
            <p>{amharic ? "ከገቡ በኋላ የHydroOS ቋንቋዎን ይምረጡ። ምርጫዎ በዚህ መሣሪያ ላይ ይቀመጣል።" : "Choose the language you prefer after signing in. Your choice is saved on this device and remains active as you navigate HydroOS."}</p>
          </div>
        </div>
        <div className="max-w-2xl rounded-2xl border border-[#dcebe5] bg-white p-5 shadow-sm">
          <label className="mb-2 block text-sm font-bold text-[#28564f]">{amharic ? "የሚመርጡት ቋንቋ" : "Choose language"}</label>
          <select value={language} onChange={(event) => setLanguage(event.target.value)} className="w-full rounded-xl border border-[#cbded7] bg-white px-4 py-3 text-sm text-[#214d45] outline-none focus:border-[#16836c]">
            <option value="en">English</option>
            <option value="am">አማርኛ (Amharic)</option>
          </select>
          <p className="mt-3 text-xs leading-5 text-[#78918e]">{amharic ? "ማስታወሻ፦ የቋንቋ ማዕቀፉ እና የተተረጎሙ ስክሪኖች በቀስታ እየተስፋፉ ናቸው። አሁን ያልተተረጎሙ ሞጁሎች በእንግሊዝኛ ሊታዩ ይችላሉ።" : "Note: The language framework and translated screens are being expanded incrementally. Modules that do not yet have translations may still appear in English."}</p>
        </div>
      </section>
    </AdminLayout>
  );
}
