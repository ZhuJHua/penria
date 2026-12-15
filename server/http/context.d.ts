import "h3";

declare module "h3" {
  interface H3EventContext {
    boundedRequest?: Request;
    bodyLimitExceeded?: () => boolean;
    clientIp?: string;
    setupRequired?: boolean;
    cspNonce?: string;
  }
}
