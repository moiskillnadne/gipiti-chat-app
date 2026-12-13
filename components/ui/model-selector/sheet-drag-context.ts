"use client";

import { createContext, type PointerEvent, useContext } from "react";

type StartSheetDrag = (event: PointerEvent) => void;

/** Lets the sheet's top area (handle, title row) start a drag-to-close. */
export const SheetDragContext = createContext<StartSheetDrag | null>(null);

/** The start-drag handler of the surrounding sheet; null outside a sheet. */
export function useSheetDragStart(): StartSheetDrag | null {
  return useContext(SheetDragContext);
}
