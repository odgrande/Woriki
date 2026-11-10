// Major markets across Nigeria, mixed by region so it never reads as Lagos only.
const markets = [
  'Balogun, Lagos', 'Onitsha Main Market', 'Kantin Kwari, Kano', 'Dugbe, Ibadan', 'Oil Mill, Port Harcourt',
  'Trade Fair, Lagos', 'Ariaria, Aba', 'Wuse, Abuja', 'Oba Market, Benin City', 'Alaba International, Lagos',
  'Kurmi, Kano', 'Ogbete, Enugu', 'Bodija, Ibadan', 'Computer Village, Ikeja', 'Nkwo Nnewi',
  'Kasuwan Barci, Kaduna', 'Watt Market, Calabar', 'Idumota, Lagos', 'Ogbeogonogo, Asaba', 'Garki, Abuja',
  'Itoku, Abeokuta', 'Ladipo, Lagos', 'Terminus, Jos', 'Akpan Andem, Uyo', 'Oke-Arin, Lagos',
  'Mile One, Port Harcourt', 'Singer, Kano', 'Eke Awka', 'Oja Oba, Ilorin', 'Mile 12, Lagos', 'Tejuosho, Yaba', 'Monday Market, Maiduguri',
];

/** The marquee of Nigerian markets Woriki is built for (pauses for people who turn motion off). */
export default function Ticker({ className = '' }: { className?: string }) {
  const row = [...markets, ...markets];
  return (
    <section aria-label="Markets Woriki is built for" className={`ticker-wrap bg-black text-concrete border-beam-b overflow-hidden ${className}`}>
      <ul className="ticker flex w-max font-tech text-xs uppercase tracking-widest" style={{ animationDuration: `${markets.length * 4}s` }}>
        {row.map((m, i) => (
          <li key={i} className="flex items-center gap-6 px-6 py-3 whitespace-nowrap" aria-hidden={i >= markets.length}>
            <span className="w-1.5 h-1.5 bg-signal" aria-hidden /> {m}
          </li>
        ))}
      </ul>
    </section>
  );
}
