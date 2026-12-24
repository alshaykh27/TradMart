"use client";

import { useEffect } from "react";
import { captureAttributionFromLocation } from "@/lib/orders/attribution";

/** Stores first-touch ad attribution (UTM/fbclid) for the session. Renders nothing. */
export default function AttributionCapture() {
  useEffect(() => {
    captureAttributionFromLocation();
  }, []);
  return null;
}
