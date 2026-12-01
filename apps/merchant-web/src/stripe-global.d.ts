interface Window {
  Stripe?: (key: string) => {
    initCheckoutFormSdk: (opts: {
      clientSecret: Promise<string> | string;
      appearance: Record<string, unknown>;
    }) => {
      createForm: (opts: { layout: string }) => {
        mount: (selector: string) => void;
        on: (event: 'confirm', handler: (event: unknown) => void) => void;
      };
      loadActions: () => Promise<
        | {
            type: 'success';
            actions: {
              confirm: (opts: { formConfirmEvent: unknown }) => Promise<void>;
            };
          }
        | { type: 'error'; error: unknown }
      >;
    };
  };
}
