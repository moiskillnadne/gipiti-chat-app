import { type NextRequest, NextResponse } from "next/server";
import { fetchWithDeadline } from "@/server/http/fetch-with-deadline";
import {
  emailConfig,
  resend,
  resendWebhookSecret,
} from "@/server/integrations/resend/client";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { extractEmailAddress } from "@/server/modules/email/extract-email-address";
import { forwardEmail } from "@/server/modules/email/forward-email";
import {
  type DeliveryEvent,
  handleDeliveryEvent,
} from "@/server/modules/lifecycle-emails/handle-delivery-event";

type EmailReceivedEvent = {
  type: "email.received";
  created_at: string;
  data: {
    email_id: string;
    created_at: string;
    from: string;
    to: string[];
    cc: string[];
    bcc: string[];
    message_id: string;
    subject: string;
    attachments: Array<{
      id: string;
      filename: string;
      content_type: string;
      content_disposition: string;
      content_id?: string;
    }>;
  };
};

type WebhookEvent = EmailReceivedEvent | { type: string };

function verifyWebhook(
  payload: string,
  headers: {
    "svix-id": string | null;
    "svix-timestamp": string | null;
    "svix-signature": string | null;
  }
): WebhookEvent | null {
  // Without the secret the sender cannot be verified, so nothing is accepted:
  // parsing the payload anyway would let anyone trigger a forward.
  if (!resendWebhookSecret) {
    console.error(
      "[ResendWebhook] RESEND_WEBHOOK_SECRET is not configured, rejecting webhook"
    );
    return null;
  }

  const id = headers["svix-id"];
  const timestamp = headers["svix-timestamp"];
  const signature = headers["svix-signature"];

  if (!id || !timestamp || !signature) {
    console.error("[ResendWebhook] Missing required Svix headers");
    return null;
  }

  try {
    const result = resend.webhooks.verify({
      payload,
      headers: { id, timestamp, signature },
      webhookSecret: resendWebhookSecret,
    });
    return result as WebhookEvent;
  } catch (error) {
    console.error("[ResendWebhook] Webhook verification failed:", error);
    return null;
  }
}

const ATTACHMENT_TIMEOUT_MS = 20_000;

async function fetchAttachmentContent(
  emailId: string,
  attachmentId: string
): Promise<string | null> {
  try {
    return await fetchWithDeadline({
      url: `https://api.resend.com/emails/${emailId}/attachments/${attachmentId}`,
      operation: "Resend attachment",
      timeoutMs: ATTACHMENT_TIMEOUT_MS,
      init: {
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        },
      },
      read: async (response) => {
        if (!response.ok) {
          console.error(
            `[ResendWebhook] Failed to fetch attachment ${attachmentId}:`,
            response.status
          );
          return null;
        }

        const arrayBuffer = await response.arrayBuffer();
        return Buffer.from(arrayBuffer).toString("base64");
      },
    });
  } catch (error) {
    console.error(
      `[ResendWebhook] Error fetching attachment ${attachmentId}:`,
      error
    );
    return null;
  }
}

export async function POST(request: NextRequest): Promise<Response> {
  const payload = await request.text();

  const event = verifyWebhook(payload, {
    "svix-id": request.headers.get("svix-id"),
    "svix-timestamp": request.headers.get("svix-timestamp"),
    "svix-signature": request.headers.get("svix-signature"),
  });

  if (!event) {
    return NextResponse.json({ error: "Invalid webhook" }, { status: 400 });
  }

  if (event.type !== "email.received") {
    try {
      await handleDeliveryEvent(event as DeliveryEvent);
    } catch (error) {
      // 500, so that Svix delivers the event again.
      console.error(
        "[ResendWebhook] Failed to handle a delivery event",
        describeErrorSafely(error)
      );
      return NextResponse.json(
        { error: "Internal server error" },
        { status: 500 }
      );
    }
    return NextResponse.json({ received: true });
  }

  const emailEvent = event as EmailReceivedEvent;

  // Our own mail coming back would be forwarded again and again.
  if (
    extractEmailAddress(emailEvent.data.from) ===
    extractEmailAddress(emailConfig.from)
  ) {
    console.warn(
      "[ResendWebhook] Skipped an email sent from our own sending address"
    );
    return NextResponse.json({ received: true });
  }

  console.info(
    `[ResendWebhook] Received email from ${emailEvent.data.from} to ${emailEvent.data.to.join(", ")}`
  );

  try {
    const { data: emailContent, error: contentError } =
      await resend.emails.receiving.get(emailEvent.data.email_id);

    if (contentError || !emailContent) {
      console.error(
        "[ResendWebhook] Failed to fetch email content:",
        contentError
      );
      return NextResponse.json(
        { error: "Failed to fetch email content" },
        { status: 500 }
      );
    }

    const attachments: Array<{
      filename: string;
      content: string;
      content_type: string;
    }> = [];

    for (const att of emailEvent.data.attachments) {
      const content = await fetchAttachmentContent(
        emailEvent.data.email_id,
        att.id
      );
      if (content) {
        attachments.push({
          filename: att.filename,
          content,
          content_type: att.content_type,
        });
      }
    }

    const result = await forwardEmail({
      receivedEmailId: emailEvent.data.email_id,
      originalFrom: emailEvent.data.from,
      originalTo: emailEvent.data.to,
      subject: emailEvent.data.subject,
      html: emailContent.html ?? undefined,
      text: emailContent.text ?? undefined,
      attachments: attachments.length > 0 ? attachments : undefined,
    });

    if (!result.success) {
      console.error("[ResendWebhook] Failed to forward email:", result.error);
      return NextResponse.json(
        { error: "Failed to forward email" },
        { status: 500 }
      );
    }

    return NextResponse.json({ forwarded: true });
  } catch (error) {
    console.error("[ResendWebhook] Error processing email:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
