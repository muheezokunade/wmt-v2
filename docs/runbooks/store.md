# The merch store (G-05b)

**Switched off, and empty.** There are no products, prices or delivery options in it. The screens are #495; this page covers the orders and the money.

## What happens to an order

1. The page sends what was picked and how many, the delivery choice and the buyer's details. **It never sends a price.**
2. The database checks the bag, works out the total, takes the stock and opens the order (`begin_store_order`).
3. The payments Worker opens a Paystack payment for that total.
4. The order becomes **paid** only when the Worker has asked Paystack itself, after its webhook or in the sweep.
5. An admin moves it on: packed, sent, delivered. One step at a time.

| If | Then |
| --- | --- |
| Nobody pays within 45 minutes | Paystack is asked once more, then the order is cancelled and the stock goes back |
| A bank transfer lands after that | The order is marked paid and takes its stock again. If it has sold out, the order says so, for an admin to refund |
| Paystack's amount is wrong | The order stays unpaid, with a note to check it at Paystack |
| It's refunded in full at Paystack | The order shows refunded. The stock goes back if it hadn't been sent |
| It's refunded in part | Nothing changes here. Write it down by hand |

**Refunds are made in Paystack's own dashboard.** There is no button for them here.

## Who sees what

- **Anyone:** what's on sale, and one receipt if they have its link. A receipt never has a name, email, phone or address.
- **Owner and admins of the WMT Space,** with the second sign-in step: products, stock and orders, without who bought them. Everyone here sees an order's note, so never write a buyer's details in it.
- **Approvers on the platform's staff list** (`platform_staff`, only Muheez for now): the buyer's name, email, phone and address. An approver also has to be an owner or admin of the WMT Space to open the page.
- **Paystack:** the buyer's email and the total.
- A buyer's details are only on the order, never in the audit log. An order nobody paid for loses them after 7 days.

## The share for Educate an Orphan

Each product says how its share is worked out: a percentage of the price, a percentage of the profit, or a fixed amount. The share is fixed on the order when it's bought, so changing it later doesn't change past orders. Delivery is never counted. **If the share isn't set, or a profit share has no cost price, the order is counted as "undecided", not as zero.**

## Before opening it

1. **Muheez decides:** products, prices, stock, delivery options and their prices, the share, how long to keep the details of delivered orders (kept for now), and who handles refunds and returns.
2. The store's terms, returns and privacy wording.
3. A test payment on staging, from bag to receipt, by card and by bank transfer. Then a refund.
4. **A check that a person is buying** (Turnstile, as on sign-up) on the checkout. Without it, a few addresses could hold a whole limited drop for 45 minutes at a time.
5. Set `platform_flags.merch_store` to on. Products can only be saved while it's on, so add them hidden, check them, then show them.
6. The Worker takes **test keys only** (`storeCheckout` in `workers/payments/src/store.ts`). Taking real money means removing that line, in its own PR, on Muheez's word.

**To close it at once:** set `merch_store` to off. Nobody can start an order or change a product. Payments already under way are still recorded, and paid orders can still be packed and sent.
