/// <reference types="vite/client" />

declare module '@cashfreepayments/cashfree-js' {
  export interface CashfreeInstance {
    checkout(options: {
      paymentSessionId: string;
      redirectTarget?: '_self' | '_blank' | '_top' | '_modal' | HTMLElement;
    }): Promise<{
      error?: { message?: string };
      redirect?: boolean;
      paymentDetails?: { paymentMessage?: string };
    }>;
  }

  export function load(options?: { mode?: 'sandbox' | 'production' }): Promise<CashfreeInstance | null>;
}
