import "h3";

declare module "h3" {
  interface H3EventContext {
    boundedRequest?: Request;
    cspNonce?: string;
  }
}
