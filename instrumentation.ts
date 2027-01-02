import { registerOTel } from "@vercel/otel";

export function register() {
  registerOTel({
    serviceName: "ai-chatbot",
    // The default of @vercel/otel 1: a request whose caller did not sample it stays unsampled.
    traceSampler: "parentbased_always_on",
  });
}
