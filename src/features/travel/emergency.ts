// Emergency card (V3.2, doc 14 §7): local emergency numbers and the Canadian office for each
// country of the owner's trips. Facts from Global Affairs Canada (travel.gc.ca), checked
// Dec 18, 2026: Vietnam, Taiwan and Singapore emergency pages and "Embassies, consulates and
// offices". Insurance is left out for now (owner, Dec 18, 2026). Add a country here before a trip.

export type Office = {
  name: string;
  address: string;
  phone: string;
  email: string;
};
export type CountryEmergency = {
  numbers: { label: string; number: string }[];
  offices: Office[];
  ewrcLocal?: string;
};

const COUNTRIES: Record<string, CountryEmergency> = {
  vietnam: {
    numbers: [
      { label: 'Police', number: '113' },
      { label: 'Ambulance', number: '115' },
      { label: 'Fire', number: '114' },
    ],
    offices: [
      {
        name: 'Embassy of Canada, Hanoi',
        address: '22nd Floor, Tower 1, Capital Place Building, 29 Lieu Giai Street, Hanoi',
        phone: '+84 24 3734 5000',
        email: 'hanoics@international.gc.ca',
      },
      {
        name: 'Consulate General of Canada, Ho Chi Minh City',
        address: '9th Floor, The Metropolitan, 235 Dong Khoi Street, Sai Gon ward, Ho Chi Minh City',
        phone: '+84 28 3827 9899',
        email: 'hochics@international.gc.ca',
      },
    ],
  },
  taiwan: {
    numbers: [
      { label: 'Police', number: '110' },
      { label: 'Ambulance and fire', number: '119' },
    ],
    offices: [
      {
        name: 'Canadian Trade Office in Taipei',
        address: '6F, Hua-Hsin (Citibank) Building, No. 1 SongZhi Road, Xinyi District, Taipei 110411',
        phone: '+886 2 8723 3000',
        email: 'tapei-cs@international.gc.ca',
      },
    ],
    ewrcLocal: '00-800-2326-6831',
  },
  singapore: {
    numbers: [
      { label: 'Police', number: '999' },
      { label: 'Ambulance and fire', number: '995' },
    ],
    offices: [
      {
        name: 'High Commission of Canada, Singapore',
        address: 'One George Street, #11-01, Singapore 049145',
        phone: '+65 6854 5900',
        email: 'sporeconsular@international.gc.ca',
      },
    ],
    ewrcLocal: '001-800-2326-6831',
  },
  canada: {
    numbers: [{ label: 'Police, ambulance and fire', number: '911' }],
    offices: [],
  },
};

/** Canada's Emergency Watch and Response Centre, Ottawa: 24/7, collect calls accepted. */
export const EWRC = {
  phone: '+1 613 996 8885',
  email: 'sos@international.gc.ca',
};

export function emergencyFor(country: string | null | undefined): CountryEmergency | null {
  const c = (country ?? '').trim().toLowerCase();
  return COUNTRIES[c === 'viet nam' ? 'vietnam' : c] ?? null;
}

/** A phone number as a tel: link. */
export function telLink(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`;
}
