/**
 * Structured address parts for the chair landing-page order form.
 *
 * Only the minimum needed for a deliverable order is required: the
 * city/centre/district/village plus the street (or a clear place
 * description). Building number, landmark and floor/apartment are optional
 * encouragements, never blockers. The parts are joined into the single
 * `address` string the order API already accepts — no API, database or
 * Safka payload change.
 */
export type ChairAddressParts = {
  /** المدينة/المركز أو الحي/القرية — required */
  area: string;
  /** الشارع أو وصف مكان واضح — required */
  street: string;
  /** رقم العمارة أو المنزل — optional */
  building: string;
  /** أقرب علامة مميزة — optional */
  landmark: string;
  /** الدور/الشقة — optional */
  floor?: string;
};

export type ChairAddressField = "area" | "street";
export type ChairAddressErrors = Partial<Record<ChairAddressField, string>>;

const REQUIRED_MIN_LENGTH: Record<ChairAddressField, number> = {
  area: 3,
  street: 3,
};

const MESSAGES: Record<ChairAddressField, string> = {
  area: "اكتب المركز أو المدينة",
  street: "اكتب اسم الشارع أو وصف واضح للمكان",
};

export const CHAIR_ADDRESS_LABELS: Record<ChairAddressField, string> = {
  area: "المركز / المدينة",
  street: "الشارع",
};

/** Required parts still missing or too short, in display order. */
export function missingChairAddressParts(parts: ChairAddressParts): ChairAddressField[] {
  return (Object.keys(REQUIRED_MIN_LENGTH) as ChairAddressField[]).filter(
    (field) => parts[field].trim().length < REQUIRED_MIN_LENGTH[field],
  );
}

export function validateChairAddress(parts: ChairAddressParts): ChairAddressErrors {
  const errors: ChairAddressErrors = {};
  for (const field of missingChairAddressParts(parts)) {
    errors[field] = MESSAGES[field];
  }
  return errors;
}

/**
 * Optional parts the customer has not filled yet — used only for a gentle
 * encouragement line, never to block submission.
 */
export function optionalChairAddressHints(parts: ChairAddressParts): string[] {
  const hints: string[] = [];
  if (!parts.building.trim()) hints.push("رقم العمارة أو المنزل");
  if (!parts.landmark.trim()) hints.push("أقرب علامة مميزة");
  return hints;
}

/**
 * Join the parts into one clear, organised address line for the existing
 * `address` field. Empty optional parts are omitted. The alternate phone is
 * appended once, and only when it differs from the main phone.
 */
export function buildChairAddress(
  parts: ChairAddressParts,
  altPhone?: string,
  mainPhone?: string,
): string {
  const segments = [
    `المركز/المدينة: ${parts.area.trim()}`,
    `الشارع: ${parts.street.trim()}`,
  ];
  if (parts.building.trim()) segments.push(`عمارة/منزل: ${parts.building.trim()}`);
  if (parts.landmark.trim()) segments.push(`أقرب علامة مميزة: ${parts.landmark.trim()}`);
  if (parts.floor?.trim()) segments.push(`الدور/الشقة: ${parts.floor.trim()}`);
  const alt = altPhone?.trim();
  if (alt && alt !== mainPhone?.trim()) {
    segments.push(`رقم بديل للمتابعة: ${alt}`);
  }
  return segments.join(" — ");
}
