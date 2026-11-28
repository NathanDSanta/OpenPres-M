import { useEffect, useState } from "react";
import { AlertTriangle, LoaderCircle } from "lucide-react";

/** How many pages the preview draws (the import takes them all). */
const PREVIEW_PAGES = 12;

/** The first pages of a PDF (or of a presentation converted on the server), as pictures. */
export default function PicturesPreview({ pdf, converting }: { pdf: () => Promise<Uint8Array>; converting: string | null }) {
  const [pages, setPages] = useState<string[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const urls: string[] = [];
    void (async () => {
      try {
        const { openPdf, renderPage } = await import("@/lib/import/pdf");
        const doc = await openPdf(await pdf());
        if (cancelled) return void doc.loadingTask.destroy();
        setTotal(doc.numPages);
        for (let n = 1; n <= Math.min(doc.numPages, PREVIEW_PAGES) && !cancelled; n++) {
          const url = URL.createObjectURL(await renderPage(doc, n, 480, 270));
          urls.push(url);
          if (!cancelled) setPages([...urls]);
        }
        void doc.loadingTask.destroy();
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      cancelled = true;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
    // The key of the component changes with the file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (error) {
    return (
      <div className="import-problem">
        <AlertTriangle size={18} />
        <div>
          <strong>The pages can't be shown as pictures</strong>
          <span>{error}</span>
          <span className="muted small">Choose “As text slides” for PDF and PowerPoint, or save the file as PDF.</span>
        </div>
      </div>
    );
  }
  return (
    <>
      <p className="muted small import-method">
        {total === null
          ? converting
            ? `Turning the slides into pictures with ${converting}…`
            : "Reading the pages…"
          : `${total} page${total === 1 ? "" : "s"} become pictures in a new Media folder, shown one by one with next and previous.${total > PREVIEW_PAGES ? ` The first ${PREVIEW_PAGES} are shown here.` : ""}`}
      </p>
      <div className="import-pictures">
        {pages.map((url, i) => (
          <figure key={url} className="import-picture">
            <img src={url} alt={`Page ${i + 1}`} />
            <figcaption>{i + 1}</figcaption>
          </figure>
        ))}
        {total !== null && pages.length < Math.min(total, PREVIEW_PAGES) && (
          <div className="import-picture loading">
            <LoaderCircle size={18} className="spin" />
          </div>
        )}
        {total === null && (
          <div className="import-picture loading">
            <LoaderCircle size={18} className="spin" />
          </div>
        )}
      </div>
    </>
  );
}
