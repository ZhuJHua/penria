/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    clientIp: string;
    rawRemoteAddress?: string;
    proxyHeaders?: Record<string, string>;
    boundedRequest?: Request;
    bodyLimitExceeded?: () => boolean;
    setupRequired?: boolean;
  }
}
