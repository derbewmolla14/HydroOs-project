import { useState } from "react";
import { Download, FileSpreadsheet, FileText, Presentation, X } from "lucide-react";
import { api } from "../../api";

const formats = [
  { value: "xlsx", label: "Excel (.xlsx)", icon: FileSpreadsheet },
  { value: "pdf", label: "PDF (.pdf)", icon: FileText },
  { value: "pptx", label: "PowerPoint (.pptx)", icon: Presentation },
];

export function ExportDialog({ endpoint, params = {}, title = "Export data", filename = "hydroos-export", sections = [], label = "Download", disabled = false }) {
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState("xlsx");
  const [selected, setSelected] = useState(sections.map((s) => s.value));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function download() {
    setBusy(true); setError("");
    try {
      const query = { ...params, format };
      if (sections.length) query.sections = selected.join(",");
      const response = await api.get(endpoint, { params: query, responseType: "blob" });
      const blobUrl = URL.createObjectURL(response.data);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = filename + "-" + new Date().toISOString().slice(0,10) + "." + format;
      document.body.appendChild(link); link.click(); link.remove();
      URL.revokeObjectURL(blobUrl);
      setOpen(false);
    } catch (e) {
      let message = "Export could not be generated. Check your access and try again.";
      const responseData = e.response?.data;
      if (responseData instanceof Blob) {
        try {
          const payload = JSON.parse(await responseData.text());
          message = payload.message || message;
        } catch {
          // Keep the fallback message for non-JSON download errors.
        }
      } else if (responseData?.message) {
        message = responseData.message;
      }
      setError(message);
    } finally { setBusy(false); }
  }

  return <>
    <button type="button" disabled={disabled} onClick={() => setOpen(true)} className="module-action-button inline-flex items-center gap-2 disabled:opacity-50"><Download size={16}/>{label}</button>
    {open && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4" role="presentation" onMouseDown={(e) => { if(e.target===e.currentTarget && !busy) setOpen(false); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="export-dialog-title" className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl">
        <header className="flex items-start justify-between gap-3"><div><p className="dashboard-kicker">HydroOS data tools</p><h2 id="export-dialog-title" className="text-xl font-extrabold text-[#173c3d]">{title}</h2><p className="mt-1 text-sm text-[#78918e]">Generated with your current access scope and filters.</p></div><button type="button" aria-label="Close export dialog" onClick={()=>setOpen(false)} disabled={busy}><X size={18}/></button></header>
        <fieldset className="mt-5"><legend className="mb-2 text-sm font-bold text-[#315b59]">File format</legend><div className="grid gap-2 sm:grid-cols-3">{formats.map(({value,label:formatLabel,icon:Icon})=><label key={value} className={`flex cursor-pointer items-center gap-2 rounded-lg border p-3 text-xs font-semibold ${format===value?"border-[#329b7d] bg-[#effaf5] text-[#145d50]":"border-[#dce9e5] text-[#67827c]"}`}><input type="radio" name="export-format" value={value} checked={format===value} onChange={()=>setFormat(value)}/><Icon size={16}/>{formatLabel}</label>)}</div></fieldset>
        {sections.length>0 && <fieldset className="mt-5"><legend className="mb-2 text-sm font-bold text-[#315b59]">Data to include</legend><label className="mb-2 flex items-center gap-2 text-sm text-[#58756e]"><input type="checkbox" checked={selected.length===sections.length} onChange={e=>setSelected(e.target.checked?sections.map(s=>s.value):[])}/>All data / sections</label><div className="grid gap-2 sm:grid-cols-2">{sections.map(s=><label key={s.value} className="flex items-center gap-2 text-sm text-[#58756e]"><input type="checkbox" checked={selected.includes(s.value)} onChange={e=>setSelected(old=>e.target.checked?[...old,s.value]:old.filter(v=>v!==s.value))}/>{s.label}</label>)}</div></fieldset>}
        {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <footer className="mt-6 flex justify-end gap-2"><button type="button" disabled={busy} onClick={()=>setOpen(false)} className="rounded-lg border border-[#dce9e5] px-4 py-2 text-sm">Cancel</button><button type="button" disabled={busy || (sections.length>0 && selected.length===0)} onClick={download} className="rounded-lg bg-[#145d50] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{busy?"Preparing…":"Download file"}</button></footer>
      </section>
    </div>}
  </>;
}
