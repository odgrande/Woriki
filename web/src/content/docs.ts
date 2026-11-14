// Woriki guides (woriki.app/docs): step by step, in the words sellers see on screen.
// Each guide has an id used in links (woriki.app/docs#add-products) and by the dashboard's
// "How this works" links. Only what works today; menu names exactly as in the dashboard.

export type Guide = {
  id: string;
  title: string;
  /** One or two sentences: what it is and why it helps. */
  intro: string;
  /** Where to find it, as the seller sees it. */
  where?: string;
  steps: string[];
  /** A worked example, a wholesaler's day. */
  example?: string;
  tip?: string;
  plan?: 'pro';
};
export type Section = { id: string; title: string; who: 'sellers' | 'buyers' | 'everyone'; guides: Guide[] };

export const DOCS: Section[] = [
  {
    id: 'start', title: 'Getting started', who: 'sellers', guides: [
      {
        id: 'open-store', title: 'Open your store', intro: 'Your Woriki store is your own website, your stock book and your order book in one. It is free.',
        where: 'woriki.app → Start free',
        steps: [
          'Go to woriki.app and tap Start free. Sign in with your email: Woriki sends you a code, nothing to remember.',
          'Answer three things: your business name, your WhatsApp number and the town you send from. Woriki makes your store’s web address from the name (woriki.app/s/ and its short name).',
          'Set up the authenticator app on your phone when you are ready (the reminder on every page, or Settings → Sign-in security). You need it before money can leave: card payments (Bachs), your bank account, withdrawals and staff. Recording money that came in (Payment received, a debtor paying) does not need it.',
          'Add at least 3 products (from a price list, phone photos or one at a time). Your store opens to buyers straight away; Woriki also looks at every new store and emails you if anything needs fixing.',
        ],
        example: 'Mama Bisi opens “Mama Bisi Beads” in the evening, adds 3 necklaces from her phone gallery, her WhatsApp number and “Lagos Island”. The next morning she sends her store link to her WhatsApp buyers.',
      },
      {
        id: 'home-buttons', title: 'Your home screen: four big buttons', intro: 'Today opens on the four jobs of a trading day. Big pictures and few words, made for the phone in your hand at the stall.',
        where: 'Dashboard → Today',
        steps: [
          'Speak sale (Talk am, we go write am): tap and say what you sold, like “sold three cartons of lace for ninety thousand”, or a sale on credit, like “Chidi carry 5 cartons lace, him go pay Friday”. Check what Woriki heard, then tap Save. The stock comes off by itself, and a buyer who pays later goes on Who owes me.',
          'Snap waybill (Goods don go? Snap am): the number shows how many paid orders are waiting to leave your shop. When one goes, tap it and take a photo of the waybill: the order is sent and the buyer sees the photo.',
          'Who owes me (Who never pay): the total buyers owe you. Tap to see who, and send each one a polite reminder on WhatsApp.',
          'Stock left (Wetin remain): how many items are running low. Tap to see your whole stock.',
        ],
        tip: 'Under the buttons: buyers to remind today (one tap each, on your own WhatsApp) and Today so far (sold, money in, credit given, who owes, and who sold what). Use Woriki in Pidgin, Yorùbá, Hausa or Igbo: pick it at the top of Today or in the menu. Charts are under More numbers.',
        example: 'Alhaji Musa opens Woriki at 8am. Snap waybill says 4, Who owes me says ₦640,000. He packs the 4 orders, then taps Who owes me and reminds the two buyers who are late.',
      },
      {
        id: 'switch', title: 'Bring your products in (Switch to Woriki)', intro: 'Already selling on Shopify, WooCommerce, a spreadsheet or WhatsApp? Bring everything in at once instead of typing it again.',
        where: 'Dashboard → Switch & import',
        steps: [
          'Shopify, WooCommerce or a spreadsheet: export your products as a CSV file and drop it in. Woriki matches the columns, colours and photos for you.',
          'A WhatsApp price list: paste the list you send buyers, one item per line. Prices, colours and wholesale prices are read for you.',
          'Photos on your phone: pick up to 60 photos. Each becomes a product; give two photos the same name and they become one product in two colours.',
          'Check everything on the screen before saving. Nothing is saved until you tap to save it.',
          'Photos from your old store are copied into Woriki by themselves, a few every two minutes, so they stay even after the old store closes. Switch & import shows how many are done.',
        ],
        tip: 'Then use “Tell your buyers” on the same page: a ready message with your new store link, to send on WhatsApp, post on your status and put in your Instagram bio.',
      },
      {
        id: 'store-design', title: 'Make the store look like yours', intro: 'Your logo, banner, colours and about page, so buyers see your brand, not Woriki’s.',
        where: 'Dashboard → Store design',
        steps: ['Upload your logo and a banner photo.', 'Pick your colours and the layout.', 'Write a short about text: what you sell and where your shop is.', 'Check the preview: it uses your real products, exactly as buyers see them.'],
      },
    ],
  },
  {
    id: 'products', title: 'Products and stock', who: 'sellers', guides: [
      {
        id: 'add-products', title: 'Add a product with colours and sizes', intro: 'One product, every colour and size in one grid, each with its own stock and photo.',
        where: 'Dashboard → Products → Add product',
        steps: [
          'Type the product name and a short description.',
          'Add one row for each colour or size: its price, stock and photo. Tap a colour and the photo changes to that colour on your store.',
          'Add the wholesale price and the number of pieces that unlocks it, if you sell wholesale.',
          'Add what you paid per piece (cost) if you want Woriki to show your real profit.',
          'Save. The product is on your store at once.',
        ],
        example: 'Gold earrings: Gold (₦5,000, 40 pieces), Silver (₦4,500, 25 pieces). Wholesale ₦3,500 from 12 pieces.',
      },
      {
        id: 'wholesale', title: 'Wholesale prices and resellers', intro: 'One link, two prices. Approved resellers see wholesale prices; everyone else sees retail.',
        where: 'Dashboard → Wholesalers, and Settings',
        steps: [
          'Set each product’s wholesale price and the quantity that unlocks it (Products).',
          'Choose in Settings whether buying that quantity unlocks wholesale for anyone, or only for approved resellers. You can also make the store wholesale only.',
          'Resellers tap “Reseller? Get wholesale prices” on your store and send their details.',
          'Approve them in Wholesalers. From then on they see wholesale prices on every order, even for a few pieces.',
        ],
      },
      {
        id: 'stock', title: 'One stock count for website, WhatsApp and stall', intro: 'Every sale, wherever it happens, comes off the same number, so you never sell what you no longer have.',
        where: 'Dashboard → Stock',
        steps: [
          'Online orders and WhatsApp orders take their pieces off by themselves.',
          'For a sale at the stall, tap the item in Stock and record the sale. It works without data and syncs when the network is back.',
          'New goods arrived? Tap the item and record the new stock.',
          'Stock shows how many days each item will last at your sales speed, and a reorder list you can send your supplier.',
        ],
        tip: 'You can say it the way you talk, in English or Pidgin: tap Speak to record (or Speak sale on Today), say “sold three gold earrings”, and Stock records it. Free for every store.',
      },
      {
        id: 'bundles', title: 'Bundles and sets', intro: 'Sell a set of your items at one price, like “Starter set: 2 necklaces + 1 bracelet”, from the stock you already have.',
        where: 'Dashboard → Bundles',
        steps: ['Name the bundle and pick what is inside.', 'Set one price for the set.', 'When a bundle sells, each piece inside comes off its own stock.'],
      },
      {
        id: 'price-list', title: 'Your price list for WhatsApp Status', intro: 'Today’s stock with your retail and wholesale prices as a picture, ready for WhatsApp Status.',
        where: 'Dashboard → Price list',
        steps: ['Open Price list. The picture uses today’s real stock and prices.', 'Save it, or share it to WhatsApp.', 'On Pro, Woriki emails it to you every morning at 7:30.'],
      },
    ],
  },
  {
    id: 'orders', title: 'Orders', who: 'sellers', guides: [
      {
        id: 'order-steps', title: 'From paid to delivered', intro: 'Every order moves through the same steps, and the buyer’s tracking link moves with it, so they stop calling to ask.',
        where: 'Dashboard → Orders',
        steps: [
          'Paid: the money is in. You get an email, and a pop-up if phone alerts are on.',
          'Packed: tap Mark packed when it is ready.',
          'Sent: book a courier from the order, or type the waybill yourself (bus park, your own rider).',
          'At the park: for bus park deliveries, when it has arrived for the buyer to collect.',
          'Delivered: the buyer is told, and a day later asked how it went.',
        ],
        tip: 'Tick several orders to pack, print packing slips, book couriers or export them all at once.',
      },
      {
        id: 'whatsapp-orders', title: 'WhatsApp orders paid to you directly', intro: 'Orders agreed in a chat still get a number, held pieces and a tracking link. The buyer pays you directly; Woriki never touches that money.',
        where: 'Dashboard → WhatsApp order, then Orders',
        steps: [
          'In WhatsApp order, pick the items and the buyer. The pieces are held for them.',
          'Send the message Woriki writes: the order, the total, your bank details and the tracking link. The buyer pays the agreed total, nothing added. Their tracking page shows your bank details with Copy account number and an I have paid button.',
          'When the money shows in your own bank app, open the order and tap Payment received, or share the bank alert to Woriki (Bank alert) and it finds the order for you.',
          'From there it moves like any order: packed, sent, delivered.',
        ],
        tip: 'Check your bank app, never a screenshot: screenshots and forwarded SMS can be faked.',
      },
      {
        id: 'bank-alert', title: 'Bank alert: find who paid', intro: 'Money came into your own bank account. Woriki finds the order it is for, so you never read statements or guess between two buyers who both owe ₦150,000.',
        where: 'Today → Check bank alert (also inside every unpaid order)',
        steps: [
          'Buyers pay the agreed price, nothing added. If they write their WRK- number or phone in the transfer, Woriki uses it.',
          'When the alert comes, open Bank alert and tap Paste bank alert (copy the SMS first), or on Android share the SMS straight to Woriki once the app is installed. An alert from OPay, Moniepoint or PalmPay cannot be copied: type the amount in the big ₦ box instead.',
          'Woriki reads the amount, who sent it and any WRK- number or phone, and shows every order and credit sale it fits as a big button with the buyer’s name. Tap the buyer who paid. Everyone still waiting to pay is listed below too.',
          'The payment check opens for that order: one tap on “I see ₦… · Payment received” and the stock comes off and the buyer is told. For an invoice, the amount is filled in for you to record.',
        ],
        tip: 'Use only alerts from your own bank SMS or bank app. Woriki never marks money received by itself: you always confirm.',
        example: 'Chidi and Tunde both owe ₦150,000. The alert says ₦150,000 from CHIDI OKAFOR. Woriki shows both, Chidi first because the name matches; you tap Chidi and it is paid.',
      },
      {
        id: 'i-have-paid', title: 'When a buyer says “I have paid”', intro: 'Buyers see your bank details on their invoice or tracking page, with Copy account number and an I have paid button.',
        where: 'Orders (Buyer says paid) and Credit · unpaid',
        steps: [
          'Your bank details are asked for when you open your store (Settings → Where buyers pay you). Every invoice and WhatsApp order shows them, even ones made by voice. Invoices and WhatsApp orders cannot be sent without them.',
          'After your store’s first day, new or changed bank details need your authenticator code and are checked by Woriki before buyers see them (usually within a working day). You are emailed each time, so nobody can change them quietly.',
          'When the buyer taps I have paid, you get an alert and an email, and the order or credit sale is marked “Buyer says paid”. Their WhatsApp opens with a message to you too.',
          'Open your own bank app. Only when you see the money, tap Payment received (order) or Money received (credit sale).',
        ],
        tip: 'I have paid is not proof. Fraudsters send fake messages and screenshots: check your bank app every time.',
      },
      {
        id: 'credit-on-orders', title: 'Credit sales on Orders', intro: 'Goods given now and paid later have their own tab on Orders, so nothing disappears.',
        where: 'Orders → Credit · unpaid',
        steps: [
          'Every unpaid credit sale is listed with what is owed and the pay day; late ones are red.',
          'Remind sends a WhatsApp message with your bank details from your own phone. Snap waybill sends the goods. Money received records what came in.',
          'Need to change the buyer’s number, the pay day, the note or your bank details? Open the sale and tap Edit details. The items and amounts stay as recorded.',
        ],
      },
      {
        id: 'bus-zones', title: 'Bus fees by where the buyer is', intro: 'A bus to Onitsha does not cost what a bus to Ibadan costs. Set a fee for each zone of states.',
        where: 'Settings → Bus parks',
        steps: [
          'Tap Set fees by zone. Woriki starts you with Lagos & South-West, South-East, South-South and North.',
          'Type each zone’s fee, rename zones, move states between them, or add your own zone for a state or city.',
          'Everywhere else uses the one fee below. A fee of 0 means the buyer pays at the park.',
        ],
        example: 'South-East ₦6,000, North ₦9,000, everywhere else ₦4,000. A buyer in Anambra sees ₦6,000 at checkout.',
      },
      {
        id: 'undo-payment', title: 'Undo a payment you confirmed by mistake', intro: 'Tapped Payment received but the money never came? Undo it before anything leaves your shop.',
        where: 'Orders → the order’s menu → Undo payment received',
        steps: [
          'Open the order and tap Undo payment received.',
          'The pieces come back to your stock, held for that buyer, and the order waits for payment again.',
          'If automatic courier booking is on, Woriki waits 15 minutes before booking after a WhatsApp payment, so you have time. If a courier was already booked, cancel it in Shipbubble.',
          'Report the buyer to Woriki from the order if they tried to trick you.',
        ],
      },
      {
        id: 'invoices', title: 'Invoices, and selling on credit', intro: 'Send an invoice as a link and PDF. Sell on credit and Woriki keeps count of who owes you.',
        where: 'Dashboard → Invoices',
        steps: [
          'Make an invoice: the buyer, the items and the prices.',
          'Send it on WhatsApp or by email. When paid, it becomes an order by itself.',
          'Giving the goods now and being paid later? Tick “Goods given now”: the goods come off your stock and the buyer shows in Who owes you.',
          'Late payers with an email are reminded by themselves; one tap sends a polite WhatsApp reminder.',
        ],
        example: 'Chidi takes 3 cartons on Monday and promises to pay Friday. Tick “Goods given now”. Friday evening Who owes you still shows Chidi, ₦180,000, so you send the reminder.',
        tip: 'Faster: tap Speak sale on Today and say “Chidi carry 3 cartons, him go pay Friday”. Woriki fills in Chidi’s number if he has bought from you before. No number? Save it with his name only: Woriki asks for the number the first time you remind him, then keeps it.',
      },
      {
        id: 'messages', title: 'Messages with buyers', intro: 'Talk to buyers about their orders inside Woriki, with scam warnings, without giving out your number.',
        where: 'Dashboard → Messages',
        steps: ['Open a buyer’s order and write to them.', 'They read and answer in My orders, and get an email.', 'Free stores have a monthly number of new conversations; Pro has no limit.'],
      },
    ],
  },
  {
    id: 'paid', title: 'Getting paid', who: 'sellers', guides: [
      {
        id: 'get-paid', title: 'Verify your store and get paid', intro: 'Buyers pay straight into your own payment account with Bachs, Woriki’s payment provider, working with licensed banks. Woriki never holds a store’s money and takes no fee on your sales.',
        where: 'Menu → Advanced → Card payments (optional)',
        steps: [
          'Open your payment account with Bachs from Verify & get paid. It takes a few minutes.',
          'Check your identity, and add your BVN when asked.',
          'Add the business bank account your money goes to. It must be in your store’s name or your CAC business name; Woriki checks it, usually within 1 working day.',
          'When all three are done, your store gets the verified badge, and buyers can pay you by card or bank transfer.',
        ],
        tip: 'Until then, buyers order on WhatsApp and pay you directly. Woriki still holds the pieces and tracks the order.',
      },
      {
        id: 'withdraw', title: 'Withdraw to your bank', intro: 'Move your money to your bank account in two steps, with a code emailed to you, so nobody else can do it.',
        where: 'Card payments → Your balance',
        steps: [
          'Type the amount (from ₦1,000) and tap to withdraw.',
          'Woriki emails the store owner a code, valid for 10 minutes. Type it to confirm.',
          'Most transfers land within minutes. Woriki emails you when it does.',
        ],
        tip: 'For your safety, a new or changed bank account can receive money 48 hours after it is added, and only once Woriki has approved it. Saving the bank details again, or renaming the store, means Woriki checks the account again.',
      },
    ],
  },
  {
    id: 'delivery', title: 'Delivery', who: 'sellers', guides: [
      {
        id: 'couriers', title: 'Connect your courier account (Shipbubble)', intro: 'Shipbubble books GIG, Kwik, DHL and other couriers from one account. Connect it once and couriers are booked from your orders, with the waybill and tracking added by themselves.',
        where: 'Settings → Advanced → Delivery (optional)',
        steps: [
          'Create a free account at shipbubble.com and fund its wallet: couriers are paid from it.',
          'In Shipbubble: Settings, API keys. Copy your key (it starts with sb_).',
          'Paste it in Woriki with the address couriers pick up from, and tap Connect Shipbubble.',
          'Set the webhook address Woriki shows you in Shipbubble, so courier updates arrive live.',
        ],
        example: 'You fund the wallet with ₦50,000. A Lagos to Ado-Ekiti delivery costs ₦9,800: the buyer pays ₦9,800 to you with the goods, and the same ₦9,800 leaves your wallet for GIG. Delivery costs you nothing.',
      },
      {
        id: 'courier-checkout', title: 'Buyers pay the courier at checkout', intro: 'With Shipbubble connected, buyers type their address, see live courier prices, pick one and pay its exact price with the goods, straight to you.',
        where: 'Settings → Advanced → Delivery → Buyers pay the courier at checkout',
        steps: [
          'Leave “Buyers pay the courier at checkout” ticked (it is on when you connect).',
          'Buyers see the prices for their own address and the weight of their order, and pick one.',
          'When they pay, Woriki books exactly that courier by itself, if “Book couriers by themselves” is on.',
          'If no price comes back for an address, the buyer can still order and you agree delivery with them.',
        ],
      },
      {
        id: 'auto-book', title: 'Couriers booked by themselves, and your limit', intro: 'When an order is paid, Woriki books the courier the buyer paid for, or the cheapest one, without you lifting a finger.',
        where: 'Settings → Advanced → Delivery → Book couriers by themselves',
        steps: [
          'Tick “Book couriers by themselves”.',
          'Set “Book by itself only up to” (₦10,000 to start). When the buyer did not pay for the courier, say a WhatsApp order, a dearer courier waits for you with a note on the order.',
          'A courier the buyer already paid for is always booked.',
        ],
      },
      {
        id: 'snap-waybill', title: 'Snap the waybill', intro: 'Send with the courier, bus or rider you already use. One photo of the paper waybill tells the buyer their goods are on the way, so they stop calling to ask.',
        where: 'Dashboard → Snap waybill (on Today)',
        steps: [
          'Tap Snap waybill. Paid orders waiting to leave your shop are listed, oldest first, and so are goods given on credit (marked “on credit”).',
          'Tap the order, then Snap the waybill: take a photo of the paper waybill, or of the bus and its plate number.',
          'Tap who carries it (GIG, GIGM, GUO, ABC, Bus park driver, Own rider…). For a bus park driver or your own rider you can add the driver’s number; for anyone, a note like “White Sienna bus, plate ABC-123, driver Musa”, and the waybill number. All optional.',
          'Tap Mark as sent. The buyer’s page shows the photo, your note and a Call the driver button: the tracking page for an order, the invoice page for goods on credit. A buyer with an email is emailed too. One more tap tells the buyer on your own WhatsApp, or shares the photo itself. Sent by mistake? Tap Undo (within 48 hours).',
        ],
        tip: 'The photo is shrunk on your phone first, so it uploads fast on a weak network.',
        example: 'Tunde in Ado-Ekiti ordered 6 cartons. You load them on a GIGM bus at Jibowu, snap the waybill and add the driver’s number. Tunde sees the photo on his tracking page and calls the driver himself, not you.',
      },
      {
        id: 'bus-parks', title: 'Send to a bus park', intro: 'For buyers in other states who collect from a motor park, the way wholesale goods travel every day.',
        where: 'Settings → Bus parks',
        steps: [
          '“Send to a bus park” is on at checkout for every store. Untick it in Settings if you never send that way.',
          'Leave the bus fee empty and the buyer pays it when they collect, or set an amount and it is added to their order, paid to you.',
          'The buyer names the park they collect from, their town and the bus company they like.',
          'Put the goods on the bus, then tap Snap waybill and take a photo of the waybill (or type the waybill number in Orders). Mark At the park when it arrives.',
        ],
        example: 'Tunde in Ado-Ekiti picks Ajilosun Motor Park. You load his 4 cartons on an Ekiti bus at the park in Lagos on Tuesday and type waybill EK-2214. On Wednesday his link says “At the park” and he collects them.',
      },
      {
        id: 'pickup', title: 'Pickup from your shops', intro: 'Buyers can collect for free from your shop or pickup point, with your opening hours and a map.',
        where: 'Settings → Shops & pickup points, and Opening hours',
        steps: ['Add each shop with its area, hours and phone, and tick pickup.', 'Set your opening hours: your store shows “Open now” or when it opens next.', 'Buyers choose Pick up at checkout and see where.'],
      },
      {
        id: 'tracking', title: 'Tracking links for buyers', intro: 'Every buyer gets a link that shows each step, with the waybill and a map when a courier carries it.',
        steps: ['The link is in the buyer’s receipt email and on their order.', 'It moves by itself when you mark a step, or when the courier sends an update.', 'Buyers can turn on phone alerts on that page when your store is on Pro.'],
      },
    ],
  },
  {
    id: 'grow', title: 'Growing your store', who: 'sellers', guides: [
      {
        id: 'market', title: 'Woriki Market', intro: 'A free page where buyers find stores by market and by what they sell.',
        where: 'Dashboard → Market & Pro',
        steps: ['Switch your store onto Woriki Market.', 'Your store shows under your market and your goods. “Top” stores are ranked by real paid and delivered orders, never by payment.', 'Featured spots are paid adverts, always marked as such.'],
      },
      {
        id: 'reviews', title: 'Reviews from real buyers', intro: 'Only a buyer whose order was delivered can review it, once, so every star is from a real purchase.',
        steps: ['A day after delivery, the buyer is asked how it went (at most once a week per store).', 'Reviews show on your store, and stars on Woriki Market.', 'Woriki hides reviews that break the rules.'],
      },
      {
        id: 'pro', title: 'Pro, and the 30-day trial', intro: 'Free stays free forever. Pro adds tools for stores that are growing.', plan: 'pro',
        where: 'Dashboard → Market & Pro',
        steps: ['Try every Pro feature free for 30 days.', 'Pro adds your own web address, an Instagram and Facebook shop, low-stock alerts, bulk order tools, staff accounts and more.', 'See every feature and what is Free or Pro on the Features page.'],
      },
      {
        id: 'own-domain', title: 'Your own web address', intro: 'shop.yourname.com, with your Woriki store on it.', plan: 'pro',
        where: 'Dashboard → Market & Pro',
        steps: ['Type the address you want (you must own the name, for example from your domain company).', 'Add the record Woriki shows you at your domain company.', 'Woriki switches it on and tells you. Your woriki.app link keeps working too.'],
      },
    ],
  },
  {
    id: 'team', title: 'Team, alerts and security', who: 'sellers', guides: [
      {
        id: 'phone-alerts', title: 'Phone alerts for new orders', intro: 'A pop-up on your phone the moment an order comes in, even with Woriki closed.',
        where: 'Settings → Phone alerts',
        steps: ['Open Settings on the phone you want alerts on.', 'Tick “This is my own phone” and turn alerts on. Allow notifications when the phone asks.', 'Tap Send a test alert: it pops up within a minute.', 'Nothing? Allow notifications for woriki.app in Chrome’s site settings, and check the phone is not on Do not disturb.'],
      },
      {
        id: 'staff', title: 'Staff accounts and permissions', intro: 'Let your staff record sales and pack orders without seeing your money.', plan: 'pro',
        where: 'Settings → Team',
        steps: ['Invite a staff member by email or WhatsApp.', 'Tick what they may do: stock, orders, products, buyers, invoices.', 'Only the owner sees the balance, withdraws and changes the bank account.'],
      },
      {
        id: 'security', title: 'Keeping your account safe', intro: 'Your money and store are protected by a second step only your phone can do.',
        where: 'Settings → Sign-in security',
        steps: ['Set up an authenticator app (Settings → Sign-in security). Until you do, your store works, including Payment received and recording what debtors pay; card payments, your bank account, withdrawals, changing where buyers pay you after the first day, and staff wait for it.', 'Once set up, every sign-in and every money or team action asks for its code.', 'You get an email for every new sign-in, and see your recent sign-ins in Settings.', 'Lost a phone? Sign out everywhere else from Settings, then email support@woriki.app from your account’s email.'],
      },
    ],
  },
  {
    id: 'buyers', title: 'For buyers', who: 'buyers', guides: [
      {
        id: 'buying', title: 'How to buy', intro: 'Pick what you want, check out, and pay on a secure page or on WhatsApp.',
        steps: ['Add items to your cart. A Checkout bar follows you on every page.', 'Type your name, phone and how you get it: delivery, a bus park, or pickup.', 'Pay by card or bank transfer on the secure payment page, or, for stores that take orders on WhatsApp, send the order and pay the store directly.', 'You get a receipt and a tracking link by email.'],
      },
      {
        id: 'buyer-tracking', title: 'Track your order', intro: 'Your tracking link shows every step, so you never need to call.',
        steps: ['Open the link in your receipt, or Track an order on woriki.app with your order number.', 'Every order from a store is under My orders when you sign in with the same email.', 'Collecting from a bus park? The link shows the waybill and says when it is at the park.'],
      },
      {
        id: 'buyer-problem', title: 'A problem with an order', intro: 'The store handles the goods and the delivery; Woriki steps in when something is wrong.',
        steps: ['Message the store from your order first.', 'No answer, or you think it is a scam? Use Report a problem (woriki.app/report) with your order number. It goes straight to the Woriki team.', 'If an item sold out before your payment landed, you get a full refund.'],
      },
    ],
  },
  {
    id: 'help', title: 'Help and status', who: 'everyone', guides: [
      {
        id: 'install-app', title: 'Install Woriki as an app', intro: 'Woriki opens like an app from your home screen or computer, in its own window, without the Play Store or App Store. Nothing to update: it is always the latest Woriki.',
        steps: [
          'Everything is on one page: woriki.app/download (Download the app, in the footer of every page).',
          'Android phone (Chrome): open woriki.app/download, then tap Install Woriki, or Chrome’s menu (⋮) and Install app.',
          'iPhone (Safari): open woriki.app/download, tap the Share button, then Add to Home Screen.',
          'Computer (Chrome or Edge): open woriki.app/download and click Install Woriki, or the install icon at the right end of the address bar.',
          'Woriki now has its own icon. It opens on your dashboard; phone alerts for new orders work the same.',
          'Buyers: open a store and tap Install this store as an app at the bottom. The store gets its own icon and opens straight on the store.',
        ],
        tip: 'It takes almost no space, because it is the website itself. To remove it, hold the icon and choose Uninstall or Remove.',
      },
      {
        id: 'status', title: 'Is Woriki working?', intro: 'Woriki checks itself every 15 minutes, day and night.',
        steps: ['woriki.app/status shows each part of Woriki: green when it works, red if it has a problem.', 'The Woriki team is told the moment something fails, and the page turns green again when it is fixed.'],
      },
      {
        id: 'contact', title: 'Contact Woriki', intro: 'Questions, ideas or problems: we read everything.',
        steps: ['Email support@woriki.app, or use the Contact page.', 'Say your store name and, for an order, its number (WRK-…).', 'For a scam or an unsafe store, use Report a problem instead: it is faster.'],
      },
    ],
  },
];

/** Every guide, for the dashboard's "How this works" links and the search. */
export const GUIDES = DOCS.flatMap((s) => s.guides.map((g) => ({ ...g, section: s.title })));
