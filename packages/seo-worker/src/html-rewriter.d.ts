// The parts of the Cloudflare Workers runtime this worker uses, so it does
// not need @cloudflare/workers-types.

type ContentOptions = { html?: boolean };

type RewriterElement = {
  setAttribute(name: string, value: string): RewriterElement;
  setInnerContent(content: string, options?: ContentOptions): RewriterElement;
};

declare class HTMLRewriter {
  on(
    selector: string,
    handlers: { element?(element: RewriterElement): void },
  ): HTMLRewriter;
  transform(response: Response): Response;
}

type ExecutionContext = {
  waitUntil(promise: Promise<unknown>): void;
};

type RequestInitCfProperties = {
  cf?: { cacheTtl?: number; cacheEverything?: boolean };
};
