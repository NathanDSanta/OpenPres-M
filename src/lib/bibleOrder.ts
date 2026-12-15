import { useState } from "react";

/** How word searches list verses: best matches first, or in Bible order. */
export type BibleOrder = "relevance" | "bible";

const KEY = "openpres.bibleOrder";

function saved(): BibleOrder {
  try {
    return localStorage.getItem(KEY) === "bible" ? "bible" : "relevance";
  } catch {
    return "relevance";
  }
}

/** The order chosen on this machine (best matches first until changed). */
export function useBibleOrder(): [BibleOrder, () => void] {
  const [order, setOrder] = useState<BibleOrder>(saved);
  const toggle = () => {
    const next: BibleOrder = order === "relevance" ? "bible" : "relevance";
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Only this session remembers it.
    }
    setOrder(next);
  };
  return [order, toggle];
}
