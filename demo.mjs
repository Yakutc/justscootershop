export const demoItems = [
  { title: 'Root Industries Lotus', category: 'wheels', compatibility: { diameter: 110, width: 24 }, spec: '110 × 24 мм · Black / Blu-Ray', price: 3500, image: '/media/wheel.webp', description: 'Колёса Lotus для трюкового самоката с алюминиевым сердечником.' },
  { title: 'Ethic DTC Erawan V2', category: 'decks', spec: 'Чёрная · 8 STD', price: 6900, image: '/media/deck.webp', description: 'Чёрная дека Erawan V2 для трюкового самоката.' },
  { title: 'Ethic DTC Legion V2', category: 'forks', compatibility: { compression: ['IHC'], axle: ['8 STD'] }, spec: 'IHC · 8 STD · чёрная', price: 4500, image: '/media/fork.webp', description: 'Алюминиевая вилка с компрессией IHC.' },
  { title: 'Root Industries AIR SCS', category: 'clamps', spec: '4 болта · Rocket Fuel', price: 3200, image: '/media/clamp.webp', description: 'Четырёхболтовый зажим под компрессию SCS.' }
].map((item, index) => ({ ...item, id: 'demo-' + index, demo: true }));
