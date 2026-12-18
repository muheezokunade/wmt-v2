# WhatsApp reminders (MT-07)

**Switched off, and nothing can send.** WMT has no WhatsApp Business account. What exists is the rules, the Settings screen and a pretend sender used in tests.

## How it works once it's on

1. A member gives her number in Settings and ticks the box. The database refuses without the box.
2. We send a 6-digit code to that number. It works for 10 minutes, and 5 tries.
3. She types it in. From then on, her **deadline** and **last call** reminders also go to WhatsApp. They say what the push says.
4. She stops it in Settings, which removes her number, or by replying STOP, which keeps the number but sends nothing.

**What protects people**

| Risk | What stops it |
| --- | --- |
| A mistyped number | It gets one code and never a reminder |
| Someone sending codes to a stranger | 3 codes an hour for each member, and 3 a day for each number, whoever asks |
| A message after she stopped | Her number is looked up at the moment of sending |
| A late reminder | Nothing more than 3 hours late is sent |
| Admins seeing numbers | They can't. Only the member and the sender read them |

## What a real one needs

Each of these is a decision or an account, so none has been started.

1. **Muheez:** a WhatsApp Business account, directly with Meta or through a provider, and a phone number used for nothing else. There is a price per message; check it before choosing.
2. **The two templates approved** by WhatsApp: `verify_number` and `reminder`, in `whatsapp_templates`. If the approved words differ, change `body` to match. Then set `approved = true`. Until then the database hands nothing over.
3. **Privacy notice:** say that a member's number goes to WhatsApp if she turns this on.
4. **Code, one PR:**
   - a provider in `workers/notify/src/whatsapp.ts` that implements `WhatsappProvider`, its key a Worker secret;
   - a scheduled call to `runWhatsapp`, within the Worker's 50 outside requests a run;
   - a webhook for replies that checks the provider's signature, then calls `replied`.
5. **Try it on staging** with our own phones only.
6. Turn on `platform_flags.whatsapp_messages`.

**To stop everything at once:** set `platform_flags.whatsapp_messages` to off. Nothing new is queued or handed over from that moment. Members can still remove their number.
