import { Pool } from 'pg';
import { loadConfig } from '../config/env';
import { hashPassword, slugify } from '../common/crypto.util';

interface SeedPlace {
  name: string;
  category: 'restaurant' | 'cafe' | 'street_food' | 'attraction';
  locality: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  priceBand: 1 | 2 | 3 | 4;
  description: string;
  openingHoursSummary: string;
  tags: string[];
}

/**
 * Pilot dataset of 55 curated Indiranagar, Bengaluru venues (sample data for PRD validation).
 * Includes 2 deliberate near-duplicate entries to validate admin duplicate-detection & merge workflows.
 * Names are realistic sample concepts clearly labeled as source='pilot_seed'.
 */
const SEED_PLACES: SeedPlace[] = [
  // Cafes (16)
  { name: '12th Main Roast Room', category: 'cafe', locality: 'Indiranagar', city: 'Bengaluru', address: '12th Main Rd, HAL 2nd Stage, Indiranagar', lat: 12.9718, lng: 77.6411, priceBand: 2, description: 'Small-batch Chikmagalur pour-overs and sourdough toast.', openingHoursSummary: '7:30 AM – 9:30 PM', tags: ['specialty-coffee', 'breakfast', 'wifi'] },
  { name: 'Filter & Brass Coffee Bar', category: 'cafe', locality: 'Indiranagar', city: 'Bengaluru', address: '100 Feet Rd, near CMH Junction, Indiranagar', lat: 12.9784, lng: 77.6407, priceBand: 1, description: 'Classic steel-tumbler South Indian filter coffee with warm khara buns.', openingHoursSummary: '6:30 AM – 8:30 PM', tags: ['filter-coffee', 'quick-bite', 'south-indian'] },
  { name: 'Banyan Courtyard Cafe', category: 'cafe', locality: 'Indiranagar', city: 'Bengaluru', address: '7th Cross, Defence Colony, Indiranagar', lat: 12.9689, lng: 77.6382, priceBand: 2, description: 'Quiet tree-shaded patio for work sessions and cold brew.', openingHoursSummary: '8:00 AM – 10:00 PM', tags: ['outdoor', 'wifi', 'cold-brew'] },
  { name: 'Kaveri Bakehouse & Brew', category: 'cafe', locality: 'Indiranagar', city: 'Bengaluru', address: '13th Main Rd, Doopanahalli, Indiranagar', lat: 12.9668, lng: 77.6368, priceBand: 2, description: 'Laminated croissants, cardamom knots, and single-estate espresso.', openingHoursSummary: '8:00 AM – 9:00 PM', tags: ['bakery', 'pastry', 'espresso'] },
  { name: 'Corner House Reading Cafe', category: 'cafe', locality: 'Indiranagar', city: 'Bengaluru', address: '5th Main Rd, Indiranagar 2nd Stage', lat: 12.9749, lng: 77.6435, priceBand: 2, description: 'Used books, spiced chai, and baked millet snacks.', openingHoursSummary: '9:00 AM – 9:30 PM', tags: ['books', 'chai', 'quiet'] },
  { name: 'Monsoon Matcha & Tea', category: 'cafe', locality: 'Indiranagar', city: 'Bengaluru', address: '100 Feet Rd, HAL 2nd Stage, Indiranagar', lat: 12.9702, lng: 77.6414, priceBand: 3, description: 'Ceremonial matcha, hojicha lattes, and Japanese milk bread.', openingHoursSummary: '10:00 AM – 9:30 PM', tags: ['matcha', 'tea', 'desserts'] },
  { name: 'Eastside Espresso Counter', category: 'cafe', locality: 'Indiranagar', city: 'Bengaluru', address: 'CMH Rd, near Metro Station, Indiranagar', lat: 12.9781, lng: 77.6389, priceBand: 1, description: 'Fast grab-and-go espresso window near the metro entrance.', openingHoursSummary: '7:00 AM – 8:00 PM', tags: ['takeaway', 'espresso', 'commuter'] },
  { name: 'Terracotta Roasters', category: 'cafe', locality: 'Indiranagar', city: 'Bengaluru', address: '11th Main Rd, Indiranagar', lat: 12.9732, lng: 77.6396, priceBand: 2, description: 'On-site drum roaster with weekend cupping tables.', openingHoursSummary: '8:00 AM – 10:00 PM', tags: ['roastery', 'coffee-beans', 'tasting'] },
  { name: 'Pebble & Crumb Patisserie', category: 'cafe', locality: 'Indiranagar', city: 'Bengaluru', address: '6th Main Rd, Defence Colony, Indiranagar', lat: 12.9675, lng: 77.6401, priceBand: 3, description: 'Fruit tarts, pistachio choux, and light roast batch brew.', openingHoursSummary: '10:00 AM – 9:00 PM', tags: ['patisserie', 'cakes', 'coffee'] },
  { name: 'Malgudi Chai Junction', category: 'cafe', locality: 'Indiranagar', city: 'Bengaluru', address: 'Double Rd, Indiranagar', lat: 12.9647, lng: 77.6384, priceBand: 1, description: 'Ginger-cardamom kulhad chai and bun maska until late evening.', openingHoursSummary: '7:00 AM – 11:00 PM', tags: ['chai', 'budget', 'snacks'] },
  { name: 'Veranda Brunch Studio', category: 'cafe', locality: 'Indiranagar', city: 'Bengaluru', address: '12th Main Rd, 4th Cross, Indiranagar', lat: 12.9708, lng: 77.6422, priceBand: 3, description: 'All-day eggs, ragi waffles, and house kombucha.', openingHoursSummary: '8:30 AM – 5:00 PM', tags: ['brunch', 'kombucha', 'outdoor'] },
  { name: 'Old Banyan Cacao Bar', category: 'cafe', locality: 'Indiranagar', city: 'Bengaluru', address: '8th Main Rd, HAL 2nd Stage, Indiranagar', lat: 12.9729, lng: 77.6373, priceBand: 3, description: 'Bean-to-bar sipping chocolate sourced from Idukki estates.', openingHoursSummary: '11:00 AM – 10:30 PM', tags: ['chocolate', 'desserts', 'evening'] },
  { name: 'Silk & Steam Tea Room', category: 'cafe', locality: 'Indiranagar', city: 'Bengaluru', address: '100 Feet Rd, Domlur Border, Indiranagar', lat: 12.9628, lng: 77.6413, priceBand: 2, description: 'Single-origin Nilgiri and Darjeeling teas with savouries.', openingHoursSummary: '9:30 AM – 8:30 PM', tags: ['tea', 'darjeeling', 'calm'] },
  { name: 'Breeze Terrace Coffee', category: 'cafe', locality: 'Indiranagar', city: 'Bengaluru', address: '2nd Cross, Indiranagar 1st Stage', lat: 12.9799, lng: 77.6371, priceBand: 2, description: 'First-floor airy deck serving iced tonic espresso and bagels.', openingHoursSummary: '8:00 AM – 10:00 PM', tags: ['terrace', 'bagels', 'iced-coffee'] },
  { name: 'Station Road Coffee Works', category: 'cafe', locality: 'Indiranagar', city: 'Bengaluru', address: 'CMH Rd, Binnamangala, Indiranagar', lat: 12.9788, lng: 77.6424, priceBand: 1, description: 'Affordable espresso bar popular with local students and designers.', openingHoursSummary: '7:30 AM – 9:00 PM', tags: ['budget', 'wifi', 'espresso'] },
  // Deliberate near-duplicate for FR-02 admin merge testing
  { name: '12th Main RoastRoom', category: 'cafe', locality: 'Indiranagar', city: 'Bengaluru', address: '12th Main, HAL Second Stage, Indiranagar', lat: 12.97183, lng: 77.64114, priceBand: 2, description: 'Duplicate sample listing for admin merge verification.', openingHoursSummary: '7:30 AM – 9:30 PM', tags: ['coffee', 'duplicate-test'] },

  // Restaurants (18)
  { name: 'Kodagu Hearth Kitchen', category: 'restaurant', locality: 'Indiranagar', city: 'Bengaluru', address: '12th Main Rd, Indiranagar', lat: 12.9721, lng: 77.6418, priceBand: 3, description: 'Coorgi pandi curry, akki roti, and bamboo shoot stir-fries.', openingHoursSummary: '12:00 PM – 11:00 PM', tags: ['coorgi', 'regional', 'dinner'] },
  { name: 'Coastal Banana Leaf', category: 'restaurant', locality: 'Indiranagar', city: 'Bengaluru', address: '100 Feet Rd, Indiranagar', lat: 12.9756, lng: 77.6409, priceBand: 2, description: 'Mangalorean neer dosa, kori rotti, and fresh fish thalis.', openingHoursSummary: '12:00 PM – 3:30 PM, 7:00 PM – 10:30 PM', tags: ['mangalorean', 'seafood', 'thali'] },
  { name: 'Guntur Spice House', category: 'restaurant', locality: 'Indiranagar', city: 'Bengaluru', address: 'CMH Rd, Indiranagar 1st Stage', lat: 12.9776, lng: 77.6378, priceBand: 2, description: 'Andhra meals on plantain leaf with gongura pachadi and gunpowder.', openingHoursSummary: '11:45 AM – 10:30 PM', tags: ['andhra', 'spicy', 'lunch'] },
  { name: 'Millets & Ember', category: 'restaurant', locality: 'Indiranagar', city: 'Bengaluru', address: '13th Main Rd, Indiranagar', lat: 12.9672, lng: 77.6388, priceBand: 3, description: 'Wood-fired seasonal plates built around Karnataka heirloom millets.', openingHoursSummary: '12:30 PM – 11:00 PM', tags: ['modern-indian', 'wood-fired', 'vegetarian-options'] },
  { name: 'Namma Darshini Deluxe', category: 'restaurant', locality: 'Indiranagar', city: 'Bengaluru', address: '80 Feet Rd, Indiranagar', lat: 12.9742, lng: 77.6481, priceBand: 1, description: 'Crisp ghee roast masala dosa, rava idli, and bisibele bath.', openingHoursSummary: '7:00 AM – 10:00 PM', tags: ['vegetarian', 'dosa', 'south-indian'] },
  { name: 'Deccan Dum Biryani', category: 'restaurant', locality: 'Indiranagar', city: 'Bengaluru', address: 'Double Rd, Indiranagar', lat: 12.9652, lng: 77.6395, priceBand: 2, description: 'Slow-cooked handi biryanis with mirchi ka salan and double ka meetha.', openingHoursSummary: '12:00 PM – 11:30 PM', tags: ['biryani', 'hyderabadi', 'family'] },
  { name: 'Kumo Ramen House', category: 'restaurant', locality: 'Indiranagar', city: 'Bengaluru', address: '100 Feet Rd, 6th Cross, Indiranagar', lat: 12.9711, lng: 77.6406, priceBand: 3, description: '18-hour tonkotsu and miso broths with handmade alkaline noodles.', openingHoursSummary: '12:00 PM – 10:30 PM', tags: ['ramen', 'japanese', 'noodles'] },
  { name: 'Amma’s Malabar Mess', category: 'restaurant', locality: 'Indiranagar', city: 'Bengaluru', address: '9th Main Rd, Doopanahalli, Indiranagar', lat: 12.9661, lng: 77.6359, priceBand: 1, description: 'Flaky parotta, stew, and Kerala red-rice meals.', openingHoursSummary: '12:00 PM – 10:00 PM', tags: ['kerala', 'budget', 'meals'] },
  { name: 'Saffron & Clay Dhaba', category: 'restaurant', locality: 'Indiranagar', city: 'Bengaluru', address: '80 Feet Rd, near ESI, Indiranagar', lat: 12.9765, lng: 77.6462, priceBand: 2, description: 'Tandoori rotis, smoky dal makhani, and lassi served in earthen tumblers.', openingHoursSummary: '12:00 PM – 11:30 PM', tags: ['north-indian', 'tandoor', 'dinner'] },
  { name: 'Little Saigon Pho Bar', category: 'restaurant', locality: 'Indiranagar', city: 'Bengaluru', address: '12th Main Rd, 7th Cross, Indiranagar', lat: 12.9693, lng: 77.6429, priceBand: 2, description: 'Fragrant Vietnamese pho bowls, crisp banh mi, and iced drip coffee.', openingHoursSummary: '12:00 PM – 10:30 PM', tags: ['vietnamese', 'pho', 'light-meal'] },
  { name: 'Udupi Temple Tiffin', category: 'restaurant', locality: 'Indiranagar', city: 'Bengaluru', address: '10th Main Rd, Indiranagar', lat: 12.9737, lng: 77.6442, priceBand: 1, description: 'Traditional sattvic breakfast staples and afternoon banana-leaf lunch.', openingHoursSummary: '6:30 AM – 9:30 PM', tags: ['vegetarian', 'udupi', 'breakfast'] },
  { name: 'Osteria 100ft', category: 'restaurant', locality: 'Indiranagar', city: 'Bengaluru', address: '100 Feet Rd, Indiranagar 2nd Stage', lat: 12.9762, lng: 77.6403, priceBand: 4, description: 'Hand-rolled pasta, blistered Neapolitan pies, and regional Italian plates.', openingHoursSummary: '12:30 PM – 11:00 PM', tags: ['italian', 'pizza', 'date-night'] },
  { name: 'Chettinad Copper Pot', category: 'restaurant', locality: 'Indiranagar', city: 'Bengaluru', address: '11th Main Rd, Defence Colony, Indiranagar', lat: 12.9681, lng: 77.6377, priceBand: 2, description: 'Pepper chicken fry, kuzhi paniyaram, and kothu parotta.', openingHoursSummary: '12:00 PM – 10:45 PM', tags: ['chettinad', 'tamil', 'dinner'] },
  { name: 'Burma Courtyard Kitchen', category: 'restaurant', locality: 'Indiranagar', city: 'Bengaluru', address: '12th Main Rd, Indiranagar', lat: 12.9714, lng: 77.6431, priceBand: 3, description: 'Tea leaf salad, khow suey, and crispy tofu fritters.', openingHoursSummary: '12:00 PM – 11:00 PM', tags: ['burmese', 'vegan-options', 'salads'] },
  { name: 'Naga Bamboo Table', category: 'restaurant', locality: 'Indiranagar', city: 'Bengaluru', address: '4th Cross, Domlur Border, Indiranagar', lat: 12.9636, lng: 77.6404, priceBand: 2, description: 'Smoked meats, axone chutneys, and warm red-rice thalis.', openingHoursSummary: '12:30 PM – 10:00 PM', tags: ['northeastern', 'regional', 'spicy'] },
  { name: 'Mezze & Olive House', category: 'restaurant', locality: 'Indiranagar', city: 'Bengaluru', address: '100 Feet Rd, near 12th Main, Indiranagar', lat: 12.9725, lng: 77.6416, priceBand: 3, description: 'Charred pita, roasted garlic hummus, and grilled halloumi platters.', openingHoursSummary: '12:00 PM – 11:00 PM', tags: ['mediterranean', 'sharing-plates', 'vegetarian-options'] },
  { name: 'Bhatura & Lassi Co.', category: 'restaurant', locality: 'Indiranagar', city: 'Bengaluru', address: '80 Feet Rd, HAL 3rd Stage, Indiranagar', lat: 12.9772, lng: 77.6494, priceBand: 1, description: 'Punjabi chole bhature, rajma chawal, and sweet malai lassi.', openingHoursSummary: '8:30 AM – 9:30 PM', tags: ['punjabi', 'budget', 'comfort'] },
  // Deliberate near-duplicate for FR-02 admin merge testing
  { name: 'Coastal Banana Leaf Indiranagar', category: 'restaurant', locality: 'Indiranagar', city: 'Bengaluru', address: '100ft Rd, HAL 2nd Stage, Indiranagar', lat: 12.97565, lng: 77.64095, priceBand: 2, description: 'Duplicate sample listing for admin merge verification.', openingHoursSummary: '12:00 PM – 10:30 PM', tags: ['seafood', 'duplicate-test'] },

  // Street Food (16)
  { name: 'CMH Road Benne Dosa Cart', category: 'street_food', locality: 'Indiranagar', city: 'Bengaluru', address: 'CMH Rd, opposite Park, Indiranagar', lat: 12.9789, lng: 77.6398, priceBand: 1, description: 'Thick Davangere-style butter dosas crisp on the outside with potato palya.', openingHoursSummary: '7:00 AM – 11:30 AM, 5:00 PM – 9:30 PM', tags: ['dosa', 'butter', 'morning'] },
  { name: '12th Main Chaat Stall', category: 'street_food', locality: 'Indiranagar', city: 'Bengaluru', address: '12th Main Junction, Indiranagar', lat: 12.9705, lng: 77.6419, priceBand: 1, description: 'Crisp masala puri, dahi puri, and sev puri made fresh each evening.', openingHoursSummary: '4:00 PM – 10:00 PM', tags: ['chaat', 'masala-puri', 'evening'] },
  { name: 'Indiranagar Thatte Idli Point', category: 'street_food', locality: 'Indiranagar', city: 'Bengaluru', address: 'Binnamangala 1st Stage, Indiranagar', lat: 12.9803, lng: 77.6386, priceBand: 1, description: 'Steaming plate-sized idlis topped with podi and ghee.', openingHoursSummary: '6:30 AM – 12:00 PM', tags: ['idli', 'breakfast', 'budget'] },
  { name: 'Double Road Momos Corner', category: 'street_food', locality: 'Indiranagar', city: 'Bengaluru', address: 'Double Rd, near Signal, Indiranagar', lat: 12.9643, lng: 77.6379, priceBand: 1, description: 'Steamed veg and chicken momos with fiery roasted tomato chutney.', openingHoursSummary: '5:00 PM – 10:30 PM', tags: ['momos', 'evening', 'quick-bite'] },
  { name: 'Kathi Roll Express Window', category: 'street_food', locality: 'Indiranagar', city: 'Bengaluru', address: '100 Feet Rd, near Metro, Indiranagar', lat: 12.9779, lng: 77.6412, priceBand: 1, description: 'Kolkata-style flaky egg and paneer kathi rolls.', openingHoursSummary: '12:30 PM – 11:00 PM', tags: ['rolls', 'kolkata', 'late-night'] },
  { name: 'Mangalore Bajji & Buns', category: 'street_food', locality: 'Indiranagar', city: 'Bengaluru', address: '7th Cross, Doopanahalli, Indiranagar', lat: 12.9665, lng: 77.6371, priceBand: 1, description: 'Golden goli bajji, banana buns, and strong filter coffee.', openingHoursSummary: '4:00 PM – 8:30 PM', tags: ['bajji', 'snacks', 'tea-time'] },
  { name: '80ft Road Bun Nippat Stall', category: 'street_food', locality: 'Indiranagar', city: 'Bengaluru', address: '80 Feet Rd, Indiranagar', lat: 12.9751, lng: 77.6471, priceBand: 1, description: 'Old-school Bengaluru Congress bun nippat and masala soda.', openingHoursSummary: '4:30 PM – 9:30 PM', tags: ['nippat', 'local-classic', 'soda'] },
  { name: 'Pani Puri Bazaar Cart', category: 'street_food', locality: 'Indiranagar', city: 'Bengaluru', address: '13th Main, near Park Gate, Indiranagar', lat: 12.9684, lng: 77.6392, priceBand: 1, description: 'Choice of mint, tamarind, and hing waters with sprout filling.', openingHoursSummary: '4:30 PM – 9:30 PM', tags: ['pani-puri', 'chaat', 'vegetarian'] },
  { name: 'Gobi & Manchurian Corner', category: 'street_food', locality: 'Indiranagar', city: 'Bengaluru', address: 'HAL 2nd Stage Market Lane, Indiranagar', lat: 12.9735, lng: 77.6426, priceBand: 1, description: 'Wok-tossed crispy cauliflower and veg fried rice.', openingHoursSummary: '5:00 PM – 10:30 PM', tags: ['indo-chinese', 'evening', 'budget'] },
  { name: 'Wood-Fired Kulcha Cart', category: 'street_food', locality: 'Indiranagar', city: 'Bengaluru', address: '6th Main, Indiranagar 2nd Stage', lat: 12.9746, lng: 77.6422, priceBand: 1, description: 'Stuffed Amritsari kulchas with tangy chickpea gravy.', openingHoursSummary: '9:00 AM – 3:00 PM', tags: ['kulcha', 'breakfast', 'punjabi'] },
  { name: 'Vada Pav Lane', category: 'street_food', locality: 'Indiranagar', city: 'Bengaluru', address: 'CMH Rd Cross, Indiranagar', lat: 12.9774, lng: 77.6395, priceBand: 1, description: 'Mumbai-style batata vada with dry garlic chutney and fried chillies.', openingHoursSummary: '11:00 AM – 9:30 PM', tags: ['vada-pav', 'mumbai', 'quick-bite'] },
  { name: 'Sugarcane & Coconut Stand', category: 'street_food', locality: 'Indiranagar', city: 'Bengaluru', address: 'Defence Colony Park Gate, Indiranagar', lat: 12.9691, lng: 77.6366, priceBand: 1, description: 'Chilled pressed sugarcane juice with ginger-lime and tender coconut.', openingHoursSummary: '7:00 AM – 6:30 PM', tags: ['juice', 'refreshing', 'morning'] },
  { name: 'Evening Corn & Chana Cart', category: 'street_food', locality: 'Indiranagar', city: 'Bengaluru', address: '12th Main Park Corner, Indiranagar', lat: 12.9701, lng: 77.6427, priceBand: 1, description: 'Charcoal-roasted sweet corn with lime-chilli and warm chana chaat.', openingHoursSummary: '5:00 PM – 9:00 PM', tags: ['corn', 'healthy', 'park'] },
  { name: 'Ragi Mudde Tiffin Van', category: 'street_food', locality: 'Indiranagar', city: 'Bengaluru', address: 'Domlur-Indiranagar Link Rd', lat: 12.9631, lng: 77.6425, priceBand: 1, description: 'Hearty ragi balls with bassaru and soppu palya during lunch hours.', openingHoursSummary: '12:00 PM – 3:00 PM', tags: ['ragi', 'karnataka', 'lunch'] },
  { name: 'Podi Idli & Paddu Stall', category: 'street_food', locality: 'Indiranagar', city: 'Bengaluru', address: '1st Stage Market, Indiranagar', lat: 12.9806, lng: 77.6401, priceBand: 1, description: 'Golden crisp paddus with coconut and spicy red chutney.', openingHoursSummary: '7:00 AM – 11:00 AM', tags: ['paddu', 'breakfast', 'local'] },
  { name: 'Kulfi & Falooda Cart', category: 'street_food', locality: 'Indiranagar', city: 'Bengaluru', address: '100 Feet Rd Promenade, Indiranagar', lat: 12.9739, lng: 77.6408, priceBand: 1, description: 'Pistachio malai kulfi on a stick and rose-basil falooda cups.', openingHoursSummary: '6:00 PM – 11:30 PM', tags: ['dessert', 'kulfi', 'late-night'] },

  // Public Attractions (5 — PRD says "selected public attractions later", seeded for category filter validation)
  { name: 'Defence Colony Children’s Park', category: 'attraction', locality: 'Indiranagar', city: 'Bengaluru', address: '6th Main Rd, Defence Colony, Indiranagar', lat: 12.9686, lng: 77.6371, priceBand: 1, description: 'Shaded neighborhood walking loop with mature rain trees and benches.', openingHoursSummary: '5:30 AM – 8:30 PM', tags: ['park', 'walking', 'public-space'] },
  { name: 'HAL 2nd Stage Tree Avenue', category: 'attraction', locality: 'Indiranagar', city: 'Bengaluru', address: '12th Main, HAL 2nd Stage, Indiranagar', lat: 12.9712, lng: 77.6415, priceBand: 1, description: 'Popular shaded residential stroll lined with independent studios and cafes.', openingHoursSummary: 'Open 24 hours', tags: ['stroll', 'architecture', 'public-space'] },
  { name: 'Indiranagar Sangeetha Sabha', category: 'attraction', locality: 'Indiranagar', city: 'Bengaluru', address: '8th Main Rd, HAL 2nd Stage, Indiranagar', lat: 12.9731, lng: 77.6382, priceBand: 2, description: 'Community auditorium hosting Carnatic music and classical dance recitals.', openingHoursSummary: 'Event timings vary', tags: ['music', 'culture', 'auditorium'] },
  { name: 'Binnamangala Lake Walkway', category: 'attraction', locality: 'Indiranagar', city: 'Bengaluru', address: 'Old Madras Rd side, Indiranagar', lat: 12.9818, lng: 77.6419, priceBand: 1, description: 'Compact urban morning walk corridor near Binnamangala.', openingHoursSummary: '6:00 AM – 8:00 PM', tags: ['lake', 'morning-walk', 'nature'] },
  { name: '100ft Road Weekend Book Nook', category: 'attraction', locality: 'Indiranagar', city: 'Bengaluru', address: '9th Main Cross, Indiranagar', lat: 12.9722, lng: 77.6391, priceBand: 1, description: 'Independent bookshop and weekend zine/poster corner.', openingHoursSummary: '10:30 AM – 8:30 PM', tags: ['books', 'culture', 'weekend'] },
];

async function seed() {
  const cfg = loadConfig();
  const pool = new Pool({ connectionString: cfg.databaseUrl });

  try {
    // 1. Seed dev accounts (idempotent)
    const devUsers = [
      {
        email: 'admin@openreview.local',
        password: 'AdminPassword!123',
        displayName: 'OpenReview Admin',
        role: 'admin',
      },
      {
        email: 'moderator@openreview.local',
        password: 'ModPassword!123',
        displayName: 'Lead Moderator',
        role: 'moderator',
      },
      {
        email: 'merchant@openreview.local',
        password: 'MerchantPassword!123',
        displayName: 'Sample Cafe Owner',
        role: 'merchant',
      },
      {
        email: 'explorer@openreview.local',
        password: 'ExplorerPassword!123',
        displayName: 'Aarav Rao',
        role: 'consumer',
      },
    ];

    for (const u of devUsers) {
      const existing = await pool.query('SELECT id FROM users WHERE email = $1', [u.email]);
      if (existing.rowCount === 0) {
        const res = await pool.query<{ id: string }>(
          `INSERT INTO users (email, password_hash, display_name, role, age_verified_18_plus)
           VALUES ($1, $2, $3, $4, TRUE)
           RETURNING id`,
          [u.email, hashPassword(u.password), u.displayName, u.role],
        );
        const userId = res.rows[0].id;
        for (const type of ['terms', 'privacy', 'age_18_plus']) {
          await pool.query(
            `INSERT INTO consents (user_id, consent_type, version, granted) VALUES ($1, $2, '0.1', TRUE)`,
            [userId, type],
          );
        }
      }
    }

    // 2. Seed 55 Indiranagar pilot venues (idempotent by slug)
    let insertedPlaces = 0;
    for (const place of SEED_PLACES) {
      const slug = slugify(`${place.name}-${place.locality}`);
      const res = await pool.query(
        `INSERT INTO places (
           slug, name, category, locality, city, address, location, price_band,
           description, opening_hours, tags, verification_radius_meters, source, status
         )
         VALUES (
           $1, $2, $3, $4, $5, $6,
           ST_SetSRID(ST_MakePoint($8, $7), 4326)::geography,
           $9, $10, $11::jsonb, $12::text[], 100, 'pilot_seed', 'active'
         )
         ON CONFLICT (slug) DO NOTHING`,
        [
          slug,
          place.name,
          place.category,
          place.locality,
          place.city,
          place.address,
          place.lat,
          place.lng,
          place.priceBand,
          place.description,
          JSON.stringify({ summary: place.openingHoursSummary }),
          place.tags,
        ],
      );
      insertedPlaces += res.rowCount ?? 0;
    }

    const totalPlaces = await pool.query<{ count: number }>('SELECT COUNT(*)::int AS count FROM places');

    // 3. Seed one approved merchant claim & 3 pilot offers (idempotent)
    const merchantRes = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE email = 'merchant@openreview.local'`,
    );
    const cafeRes = await pool.query<{ id: string }>(
      `SELECT id FROM places WHERE slug = '12th-main-roast-room-indiranagar'`,
    );
    const bakeryRes = await pool.query<{ id: string }>(
      `SELECT id FROM places WHERE slug = 'kaveri-bakehouse-brew-indiranagar'`,
    );
    const chaatRes = await pool.query<{ id: string }>(
      `SELECT id FROM places WHERE slug = '12th-main-chaat-stall-indiranagar'`,
    );

    if (merchantRes.rows[0] && cafeRes.rows[0]) {
      const merchantId = merchantRes.rows[0].id;
      const cafeId = cafeRes.rows[0].id;
      await pool.query(
        `INSERT INTO place_claims (place_id, merchant_user_id, business_name, evidence_note, status, decision_reason, decided_at)
         VALUES ($1, $2, '12th Main Roast Room Pvt Ltd', 'Seeded pilot partner claim', 'approved', 'Pilot partner onboarded', NOW())
         ON CONFLICT DO NOTHING`,
        [cafeId, merchantId],
      );

      const seedOffers = [
        {
          placeId: cafeId,
          title: '₹25 off pour-over or espresso',
          description: 'Redeem in-store on any single-estate drink at 12th Main Roast Room.',
          terms: 'One voucher per visit. Non-cash, non-transferable. Valid on all orders above ₹100. Equal reward regardless of rating.',
          fundingSource: 'merchant_funded',
          costPoints: 100,
          faceValueInr: 25,
          inventoryTotal: 50,
        },
        {
          placeId: bakeryRes.rows[0]?.id ?? cafeId,
          title: '₹50 bakery & brew voucher',
          description: 'Enjoy ₹50 off croissants, sourdough loaves, or brewed coffee.',
          terms: 'Dine-in or takeaway only. Cannot be exchanged for cash. Limited pilot inventory.',
          fundingSource: 'platform_pilot',
          costPoints: 200,
          faceValueInr: 50,
          inventoryTotal: 25,
        },
        {
          placeId: chaatRes.rows[0]?.id ?? cafeId,
          title: '₹25 evening chaat perk',
          description: 'Pilot tasting voucher valid on masala puri or dahi puri.',
          terms: 'Valid 4 PM – 9 PM. One code per person per day. Not contingent on positive ratings.',
          fundingSource: 'platform_pilot',
          costPoints: 100,
          faceValueInr: 25,
          inventoryTotal: 40,
        },
      ];

      for (const o of seedOffers) {
        const exists = await pool.query('SELECT id FROM offers WHERE title = $1', [o.title]);
        if (exists.rowCount === 0) {
          await pool.query(
            `INSERT INTO offers (
               merchant_user_id, place_id, title, description, terms, funding_source,
               cost_points, face_value_inr, inventory_total, inventory_remaining,
               budget_max_points, status, expires_at
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, $10, 'active', NOW() + INTERVAL '90 days')`,
            [
              merchantId,
              o.placeId,
              o.title,
              o.description,
              o.terms,
              o.fundingSource,
              o.costPoints,
              o.faceValueInr,
              o.inventoryTotal,
              o.costPoints * o.inventoryTotal,
            ],
          );
          await pool.query('UPDATE places SET has_active_offer = TRUE WHERE id = $1', [o.placeId]);
        }
      }
    }

    console.log(
      `[seed] Seeded ${insertedPlaces} new places (${totalPlaces.rows[0].count} total in catalog) + pilot offers.`,
    );
    console.log('[seed] Dev-only test accounts (DO NOT USE IN PRODUCTION):');
    console.log('  admin@openreview.local     / AdminPassword!123');
    console.log('  moderator@openreview.local / ModPassword!123');
    console.log('  merchant@openreview.local  / MerchantPassword!123');
    console.log('  explorer@openreview.local  / ExplorerPassword!123');
  } finally {
    await pool.end();
  }
}

seed().catch((err) => {
  console.error('[seed] Failed:', err);
  process.exit(1);
});
