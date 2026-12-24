/**
 * Integer-paise INR currency utilities.
 * ALL monetary values in CricArena are stored and transported as integer paise
 * (1 INR = 100 paise) using safe integer/BigInt arithmetic to prevent floating-point errors.
 */

const PAISE_PER_INR = 100n;
const PAISE_PER_THOUSAND = 100_000n;
const PAISE_PER_LAKH = 10_000_000n;
const PAISE_PER_CRORE = 1_000_000_000n;

function toBigIntPaise(paise: number | bigint | string): bigint {
  if (typeof paise === "bigint") return paise;
  if (typeof paise === "string") {
    const trimmed = paise.trim();
    if (!/^-?\d+$/.test(trimmed)) {
      throw new Error(`Invalid integer paise string: "${paise}"`);
    }
    return BigInt(trimmed);
  }
  if (!Number.isInteger(paise)) {
    throw new Error(`Paise must be an integer, received ${paise}`);
  }
  return BigInt(paise);
}

/**
 * Formats integer paise into standard Indian Rupee grouping (e.g., ₹1,25,00,000).
 */
export function formatINR(
  paise: number | bigint | string,
  options: { showPaise?: boolean; showSign?: boolean } = {}
): string {
  const value = toBigIntPaise(paise);
  const isNegative = value < 0n;
  const abs = isNegative ? -value : value;

  const rupees = abs / PAISE_PER_INR;
  const remPaise = abs % PAISE_PER_INR;

  const formattedRupees = formatIndianInteger(rupees);
  const sign = isNegative ? "-" : options.showSign && value > 0n ? "+" : "";

  if (options.showPaise || remPaise > 0n) {
    return `${sign}₹${formattedRupees}.${remPaise.toString().padStart(2, "0")}`;
  }
  return `${sign}₹${formattedRupees}`;
}

/**
 * Compact Indian notation for dashboards & auction screens (e.g., ₹5.00 Cr, ₹50.00 L, ₹50K).
 */
export function formatINRCompact(paise: number | bigint | string): string {
  const value = toBigIntPaise(paise);
  const isNegative = value < 0n;
  const abs = isNegative ? -value : value;
  const sign = isNegative ? "-" : "";

  if (abs >= PAISE_PER_CRORE) {
    const whole = abs / PAISE_PER_CRORE;
    const dec = ((abs % PAISE_PER_CRORE) * 100n) / PAISE_PER_CRORE;
    return `${sign}₹${whole}.${dec.toString().padStart(2, "0")} Cr`;
  }
  if (abs >= PAISE_PER_LAKH) {
    const whole = abs / PAISE_PER_LAKH;
    const dec = ((abs % PAISE_PER_LAKH) * 100n) / PAISE_PER_LAKH;
    const decStr = dec.toString().padStart(2, "0");
    return `${sign}₹${whole}${decStr === "00" ? "" : `.${decStr}`} L`;
  }
  if (abs >= PAISE_PER_THOUSAND) {
    const whole = abs / PAISE_PER_THOUSAND;
    return `${sign}₹${whole}K`;
  }
  return formatINR(value);
}

/**
 * Parses a decimal INR string (e.g., "500000", "25000.50", "₹1,00,000") into integer paise.
 * Strictly avoids floating-point multiplication.
 */
export function parseINRToPaise(input: string): number {
  const cleaned = input.replace(/[₹,\s]/g, "").trim();
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) {
    throw new Error(`Invalid INR amount: "${input}". Enter a non-negative amount with up to 2 decimal places.`);
  }
  const rupees = BigInt(match[1] ?? "0");
  const decimals = (match[2] ?? "").padEnd(2, "0");
  const paise = rupees * PAISE_PER_INR + BigInt(decimals);
  const asNumber = Number(paise);
  if (!Number.isSafeInteger(asNumber)) {
    throw new Error("Amount exceeds safe integer range.");
  }
  return asNumber;
}

function formatIndianInteger(n: bigint): string {
  const s = n.toString();
  if (s.length <= 3) return s;
  const lastThree = s.slice(-3);
  const rest = s.slice(0, -3);
  const grouped = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${grouped},${lastThree}`;
}

export function validateFixedBidIncrement(params: {
  basePricePaise: number;
  currentHighestBidPaise: number | null;
  fixedIncrementPaise: number;
  candidateBidPaise: number;
}): { valid: boolean; minRequiredPaise: number; error?: string } {
  const { basePricePaise, currentHighestBidPaise, fixedIncrementPaise, candidateBidPaise } = params;

  if (!Number.isInteger(candidateBidPaise) || candidateBidPaise <= 0) {
    return { valid: false, minRequiredPaise: basePricePaise, error: "Bid must be a positive integer paise value." };
  }

  if (currentHighestBidPaise === null) {
    if (candidateBidPaise < basePricePaise) {
      return {
        valid: false,
        minRequiredPaise: basePricePaise,
        error: `Opening bid must be at least ${formatINR(basePricePaise)}.`,
      };
    }
    return { valid: true, minRequiredPaise: basePricePaise };
  }

  const minNext = currentHighestBidPaise + fixedIncrementPaise;
  if (candidateBidPaise < minNext) {
    return {
      valid: false,
      minRequiredPaise: minNext,
      error: `Next bid must be at least ${formatINR(minNext)} (+${formatINR(fixedIncrementPaise)} increment).`,
    };
  }
  return { valid: true, minRequiredPaise: minNext };
}
