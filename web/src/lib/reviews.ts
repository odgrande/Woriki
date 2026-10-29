// Real sellers' own words, published with their written permission (name,
// business, photo and text). Never invented, never edited beyond spelling.
// The "What sellers say" sections stay hidden while this list is empty.
export type Review = {
  name: string;
  /** e.g. "Textile wholesaler · Balogun Market, Lagos" */ what: string;
  /** e.g. "Owner, Funke Fabrics" */ role: string;
  quote: string;
  /** A photo the seller gave us, in /public/img/reviews/. */ photo?: string;
};

// Sellers who used Woriki before it opened to everyone, quoted with their permission (29 Oct 2026).
export const REVIEWS: Review[] = [
  {
    name: "Mrs. Funke Adebayo",
    what: "Textile wholesaler · Balogun Market, Lagos",
    role: "Owner, Funke Fabrics",
    quote: "Managing my stock used to be stressful, especially when customers placed large orders. Woriki helps me keep track of my inventory and sales in one place. I can focus more on growing my business.",
  },
  {
    name: "Mr. Chinedu Okafor",
    what: "Provisions distributor · Onitsha, Anambra",
    role: "Owner, Chinedu Wholesale Supplies",
    quote: "I deal with different retailers every day. Keeping records of orders, stock, and payments can get confusing. Woriki gives me a better way to organise my daily operations and know what needs attention.",
  },
  {
    name: "Mrs. Zainab Ibrahim",
    what: "Cosmetics wholesaler · Kano, Kano State",
    role: "Owner, Zainab Beauty Depot",
    quote: "With so many products and different quantities to manage, I needed a more organised system. Woriki gives me a central place to manage my business activities instead of relying entirely on handwritten notes.",
  },
  {
    name: "Mr. Tunde Bakare",
    what: "Foodstuff wholesaler · Bodija Market, Ibadan",
    role: "Owner, Bakare Foods & Commodities",
    quote: "When you sell in bulk, you need to know what is coming in and what is going out. Woriki helps me approach stock tracking and order management in a more structured way.",
  },
  {
    name: "Mrs. Amaka Eze",
    what: "Electronics accessories wholesaler · Ikeja, Lagos",
    role: "Owner, Amaka Gadgets & Accessories",
    quote: "Running a wholesale business means handling many products and customer requests. I like the idea of having my business information organised in one system. Woriki is designed for the kind of work traders like us do every day.",
  },
  {
    name: "Mrs. Akinola Bukola",
    what: "Okinni, Osogbo, Osun State",
    role: "Textile wholesaler & factory owner",
    quote: "Running a textile wholesale business with a factory comes with a lot of responsibilities, from managing stock to fulfilling customer orders. Woriki offers a smarter way to organise my business operations and keep track of what matters. It is a promising solution for wholesalers looking to run their businesses more efficiently.",
  },
];
