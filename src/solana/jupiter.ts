/**
 * Jupiter's keyless quote API, called from the browser. If the request is
 * blocked (CORS, rate limit, network) the caller falls back to the
 * pool-reserve estimate and says so.
 */
export const JUPITER_QUOTE_URL = 'https://lite-api.jup.ag/swap/v1/quote';

export interface LiveQuote {
  inAmount: bigint;
  outAmount: bigint;
  /** Jupiter's reported price impact as a fraction (0.012 = 1.2%). */
  priceImpact: number;
  routeLabels: string[];
}

/** Base units of a token worth `sellUsd` at `usdPerToken` (rounded down), the amount a live quote asks for. */
export function sellAmountBaseUnits(sellUsd: number, usdPerToken: number, decimals: number): bigint {
  return BigInt(Math.floor((sellUsd / usdPerToken) * 10 ** decimals));
}

/** `fetchImpl` lets a caller in Node pass a fetch with its own limits; the browser uses the global fetch. */
export async function jupiterQuote(
  inputMint: string,
  outputMint: string,
  amount: bigint,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<LiveQuote> {
  if (amount <= 0n) throw new Error('amount must be positive');
  const url = `${JUPITER_QUOTE_URL}?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amount}&slippageBps=50&swapMode=ExactIn`;
  let res: Response;
  try {
    res = await fetchImpl(url, { signal, headers: { Accept: 'application/json' } });
  } catch (e) {
    throw new Error(`blocked or offline (${(e as Error).message.slice(0, 80)})`);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = (await res.json()) as {
    inAmount?: string;
    outAmount?: string;
    priceImpactPct?: string;
    routePlan?: Array<{ swapInfo?: { label?: string } }>;
    error?: string;
  };
  if (!j.outAmount || !j.inAmount) throw new Error(j.error ?? 'no route');
  return {
    inAmount: BigInt(j.inAmount),
    outAmount: BigInt(j.outAmount),
    priceImpact: Number(j.priceImpactPct ?? 'NaN'),
    routeLabels: (j.routePlan ?? []).map((r) => r.swapInfo?.label ?? '?'),
  };
}
