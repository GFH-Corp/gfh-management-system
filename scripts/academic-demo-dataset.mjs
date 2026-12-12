/**
 * GFH Corp — Phase 7.3 Academic Demonstration Dataset (Synthetic Only)
 *
 * - 7 approved categories (matching CustomerHome.tsx CATEGORY_ICON_MAP)
 * - 14 realistic wholesale food & beverage products (2 per category)
 * - 14 variants with unique DEMO-* SKUs and 28 wholesale selling units (pack/box/case)
 * - 4 synthetic wholesale suppliers with RFC-2606 .example emails and null phone numbers
 * - 6 procurement purchase orders (4 received with 14 FEFO batches + 2 ordered restock POs)
 * - 5,668 received pieces, ₱60,116 received acquisition cost, ₱16,360 pending restock cost
 * - Stock scenarios: 8 normal (incl. 2 multi-lot FEFO), 4 low-stock (1-5 smallest units), 2 out-of-stock
 * - Deterministic UUIDs (v5-style via SHA-256) for strict idempotency without mutating historical QA data
 */

import crypto from 'node:crypto'

export const DEMO_SEED_NAMESPACE = 'gfh-corp:phase7.3:academic-demo:v1'

export function deterministicDemoUuid(key) {
  const hash = crypto
    .createHash('sha256')
    .update(`${DEMO_SEED_NAMESPACE}:${key}`)
    .digest()
  const bytes = Uint8Array.from(hash.subarray(0, 16))
  // Set RFC 4122 version 5 and variant 10xx bits
  bytes[6] = (bytes[6] & 0x0f) | 0x50
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Buffer.from(bytes).toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}

export const APPROVED_CATEGORIES = [
  { key: 'beverages', name: 'Beverages', sort_order: 1 },
  { key: 'coffee-dairy', name: 'Coffee & Dairy', sort_order: 2 },
  { key: 'snacks-confectionery', name: 'Snacks & Confectionery', sort_order: 3 },
  { key: 'biscuits', name: 'Biscuits', sort_order: 4 },
  { key: 'canned-goods', name: 'Canned Goods', sort_order: 5 },
  { key: 'noodles-grains', name: 'Noodles & Grains', sort_order: 6 },
  { key: 'condiments-pantry', name: 'Condiments & Pantry', sort_order: 7 },
]

export const DEMO_BRANDS = [
  { key: 'sierra-springs', name: 'Sierra Springs' },
  { key: 'citrus-grove', name: 'Citrus Grove' },
  { key: 'kape-batangas', name: 'Kape Batangas' },
  { key: 'meadow-vale', name: 'Meadow Vale' },
  { key: 'golden-crunch', name: 'Golden Crunch' },
  { key: 'cacao-harbor', name: 'Cacao Harbor' },
  { key: 'hearth-oven', name: 'Hearth & Oven' },
  { key: 'harbor-catch', name: 'Harbor Catch' },
  { key: 'ranchero-kitchen', name: 'Ranchero Kitchen' },
  { key: 'noodle-craft', name: 'Noodle Craft' },
  { key: 'kusina-heritage', name: 'Kusina Heritage' },
]

export const DEMO_SUPPLIERS = [
  {
    key: 'metro-beverages',
    name: 'Metro Beverages Trading Co.',
    contact_person: 'Ramon Villanueva',
    email: 'orders.metrobev@demo.gfh.example',
    phone: null,
    address: '148 Logistics Ave., Valenzuela City, Metro Manila',
    notes: 'Synthetic academic demo supplier for bottled water and RTD beverages.',
  },
  {
    key: 'highland-roasters',
    name: 'Highland Roasters & Dairy Supply',
    contact_person: 'Clarissa Mendoza',
    email: 'sales.highland@demo.gfh.example',
    phone: null,
    address: '82 Commerce Rd., Calamba, Laguna',
    notes: 'Synthetic academic demo supplier for coffee mixes and canned dairy.',
  },
  {
    key: 'pacific-pantry',
    name: 'Pacific Pantry Distributors',
    contact_person: 'Jerome Bautista',
    email: 'dispatch.pacificpantry@demo.gfh.example',
    phone: null,
    address: '215 Warehouse Park, Pasig City, Metro Manila',
    notes: 'Synthetic academic demo supplier for snacks, confectionery, and biscuits.',
  },
  {
    key: 'archipelago-provisions',
    name: 'Archipelago Provisions Inc.',
    contact_person: 'Marisol Aquino',
    email: 'wholesale.archipelago@demo.gfh.example',
    phone: null,
    address: '309 Harbor Industrial Zone, Navotas City, Metro Manila',
    notes: 'Synthetic academic demo supplier for canned goods, noodles, and condiments.',
  },
]

export const DEMO_PRODUCTS = [
  // 1. Beverages
  {
    key: 'demo-bev-001',
    categoryKey: 'beverages',
    brandKey: 'sierra-springs',
    supplierKey: 'metro-beverages',
    name: 'Summit Clear Purified Water',
    description: 'Clean, crisp purified drinking water packed for convenience stores and wholesale resellers.',
    sku: 'DEMO-BEV-001',
    variant_name: 'Classic',
    size_label: '500 mL PET',
    stockScenario: 'normal',
    units: [
      { key: 'pack', unit_name: 'pack', pieces_per_unit: 12, price: 132.0, is_online_enabled: true },
      { key: 'case', unit_name: 'case', pieces_per_unit: 24, price: 252.0, is_online_enabled: true },
    ],
    procurement: {
      unitKey: 'case',
      orderQty: 20,
      unitCost: 198.0,
      batches: [
        { batch_number: 'DEMO-B2612-BEV01A', expiration_date: '2027-06-30', quantity: 8 },
        { batch_number: 'DEMO-B2612-BEV01B', expiration_date: '2027-12-31', quantity: 12 },
      ],
    },
  },
  {
    key: 'demo-bev-002',
    categoryKey: 'beverages',
    brandKey: 'citrus-grove',
    supplierKey: 'metro-beverages',
    name: 'Calamansi Honey Iced Tea',
    description: 'Refreshing brewed iced tea with natural calamansi zest and light honey sweetness.',
    sku: 'DEMO-BEV-002',
    variant_name: 'Ready-to-Drink',
    size_label: '350 mL Bottle',
    stockScenario: 'low_stock',
    units: [
      { key: 'pack', unit_name: 'pack', pieces_per_unit: 6, price: 138.0, is_online_enabled: true },
      { key: 'case', unit_name: 'case', pieces_per_unit: 24, price: 528.0, is_online_enabled: true },
    ],
    procurement: {
      unitKey: 'pack',
      orderQty: 3,
      unitCost: 108.0,
      batches: [
        { batch_number: 'DEMO-B2612-BEV02A', expiration_date: '2027-05-31', quantity: 3 },
      ],
    },
  },

  // 2. Coffee & Dairy
  {
    key: 'demo-cof-001',
    categoryKey: 'coffee-dairy',
    brandKey: 'kape-batangas',
    supplierKey: 'highland-roasters',
    name: 'Barako Blend 3-in-1 Coffee Mix',
    description: 'Bold Batangas-style instant coffee mix with creamer and sugar in single-serve sachets.',
    sku: 'DEMO-COF-001',
    variant_name: 'Original Roast',
    size_label: '20 g Sachet',
    stockScenario: 'normal',
    units: [
      { key: 'pack', unit_name: 'pack', pieces_per_unit: 10, price: 85.0, is_online_enabled: true },
      { key: 'case', unit_name: 'case', pieces_per_unit: 100, price: 810.0, is_online_enabled: true },
    ],
    procurement: {
      unitKey: 'case',
      orderQty: 12,
      unitCost: 650.0,
      batches: [
        { batch_number: 'DEMO-B2612-COF01A', expiration_date: '2027-11-30', quantity: 12 },
      ],
    },
  },
  {
    key: 'demo-cof-002',
    categoryKey: 'coffee-dairy',
    brandKey: 'meadow-vale',
    supplierKey: 'highland-roasters',
    name: 'Full Cream Evaporated Milk',
    description: 'Rich evaporated milk ideal for beverages, desserts, and foodservice kitchens.',
    sku: 'DEMO-COF-002',
    variant_name: 'Rich & Creamy',
    size_label: '370 mL Can',
    stockScenario: 'out_of_stock',
    units: [
      { key: 'pack', unit_name: 'pack', pieces_per_unit: 6, price: 246.0, is_online_enabled: true },
      { key: 'case', unit_name: 'case', pieces_per_unit: 48, price: 1896.0, is_online_enabled: true },
    ],
    procurement: {
      unitKey: 'case',
      orderQty: 8,
      unitCost: 1520.0,
      pendingOrderOnly: true,
      batches: [],
    },
  },

  // 3. Snacks & Confectionery
  {
    key: 'demo-snk-001',
    categoryKey: 'snacks-confectionery',
    brandKey: 'golden-crunch',
    supplierKey: 'pacific-pantry',
    name: 'Crispy Salted Corn Chips',
    description: 'Lightly salted toasted corn chips in moisture-sealed retail foil packs.',
    sku: 'DEMO-SNK-001',
    variant_name: 'Classic Salted',
    size_label: '90 g Foil Pack',
    stockScenario: 'normal',
    units: [
      { key: 'pack', unit_name: 'pack', pieces_per_unit: 6, price: 168.0, is_online_enabled: true },
      { key: 'box', unit_name: 'box', pieces_per_unit: 24, price: 648.0, is_online_enabled: true },
    ],
    procurement: {
      unitKey: 'box',
      orderQty: 15,
      unitCost: 510.0,
      batches: [
        { batch_number: 'DEMO-B2612-SNK01A', expiration_date: '2027-08-31', quantity: 15 },
      ],
    },
  },
  {
    key: 'demo-snk-002',
    categoryKey: 'snacks-confectionery',
    brandKey: 'cacao-harbor',
    supplierKey: 'pacific-pantry',
    name: 'Milk Chocolate Peanut Bites',
    description: 'Roasted peanuts coated in smooth milk chocolate for counter displays and sari-sari resellers.',
    sku: 'DEMO-SNK-002',
    variant_name: 'Share Pouch',
    size_label: '45 g Pouch',
    stockScenario: 'low_stock',
    units: [
      { key: 'pack', unit_name: 'pack', pieces_per_unit: 12, price: 276.0, is_online_enabled: true },
      { key: 'box', unit_name: 'box', pieces_per_unit: 48, price: 1056.0, is_online_enabled: true },
    ],
    procurement: {
      unitKey: 'pack',
      orderQty: 2,
      unitCost: 216.0,
      batches: [
        { batch_number: 'DEMO-B2612-SNK02A', expiration_date: '2027-07-31', quantity: 2 },
      ],
    },
  },

  // 4. Biscuits
  {
    key: 'demo-bis-001',
    categoryKey: 'biscuits',
    brandKey: 'hearth-oven',
    supplierKey: 'pacific-pantry',
    name: 'Butter Cream Crackers',
    description: 'Flaky oven-baked butter crackers wrapped in individual snack packs.',
    sku: 'DEMO-BIS-001',
    variant_name: 'Single Serve',
    size_label: '25 g Pack',
    stockScenario: 'normal',
    units: [
      { key: 'pack', unit_name: 'pack', pieces_per_unit: 10, price: 78.0, is_online_enabled: true },
      { key: 'case', unit_name: 'case', pieces_per_unit: 100, price: 740.0, is_online_enabled: true },
    ],
    procurement: {
      unitKey: 'case',
      orderQty: 10,
      unitCost: 590.0,
      batches: [
        { batch_number: 'DEMO-B2612-BIS01A', expiration_date: '2027-10-31', quantity: 10 },
      ],
    },
  },
  {
    key: 'demo-bis-002',
    categoryKey: 'biscuits',
    brandKey: 'hearth-oven',
    supplierKey: 'pacific-pantry',
    name: 'Vanilla Wafer Sandwiches',
    description: 'Crisp layered wafers with vanilla cream filling, packed for retail resellers.',
    sku: 'DEMO-BIS-002',
    variant_name: 'Cream Filled',
    size_label: '32 g Pack',
    stockScenario: 'out_of_stock',
    units: [
      { key: 'pack', unit_name: 'pack', pieces_per_unit: 10, price: 92.0, is_online_enabled: true },
      { key: 'box', unit_name: 'box', pieces_per_unit: 60, price: 528.0, is_online_enabled: true },
    ],
    procurement: {
      unitKey: 'box',
      orderQty: 10,
      unitCost: 420.0,
      pendingOrderOnly: true,
      batches: [],
    },
  },

  // 5. Canned Goods
  {
    key: 'demo-can-001',
    categoryKey: 'canned-goods',
    brandKey: 'harbor-catch',
    supplierKey: 'archipelago-provisions',
    name: 'Sardines in Tomato Sauce',
    description: 'Tender tamban sardines simmered in seasoned tomato sauce in easy-open cans.',
    sku: 'DEMO-CAN-001',
    variant_name: 'Regular',
    size_label: '155 g Easy-Open Can',
    stockScenario: 'normal',
    units: [
      { key: 'pack', unit_name: 'pack', pieces_per_unit: 6, price: 156.0, is_online_enabled: true },
      { key: 'case', unit_name: 'case', pieces_per_unit: 48, price: 1200.0, is_online_enabled: true },
    ],
    procurement: {
      unitKey: 'case',
      orderQty: 12,
      unitCost: 960.0,
      batches: [
        { batch_number: 'DEMO-B2612-CAN01A', expiration_date: '2027-09-30', quantity: 5 },
        { batch_number: 'DEMO-B2612-CAN01B', expiration_date: '2028-03-31', quantity: 7 },
      ],
    },
  },
  {
    key: 'demo-can-002',
    categoryKey: 'canned-goods',
    brandKey: 'ranchero-kitchen',
    supplierKey: 'archipelago-provisions',
    name: 'Chunky Beef Corned Meat',
    description: 'Savory shredded beef corned meat ready for quick household and canteen meals.',
    sku: 'DEMO-CAN-002',
    variant_name: 'Classic',
    size_label: '175 g Can',
    stockScenario: 'low_stock',
    units: [
      { key: 'pack', unit_name: 'pack', pieces_per_unit: 6, price: 348.0, is_online_enabled: true },
      { key: 'case', unit_name: 'case', pieces_per_unit: 24, price: 1344.0, is_online_enabled: true },
    ],
    procurement: {
      unitKey: 'pack',
      orderQty: 4,
      unitCost: 276.0,
      batches: [
        { batch_number: 'DEMO-B2612-CAN02A', expiration_date: '2028-01-31', quantity: 4 },
      ],
    },
  },

  // 6. Noodles & Grains
  {
    key: 'demo-ndl-001',
    categoryKey: 'noodles-grains',
    brandKey: 'noodle-craft',
    supplierKey: 'archipelago-provisions',
    name: 'Savory Chicken Instant Noodles',
    description: 'Quick-cook instant mami noodles with aromatic chicken seasoning broth.',
    sku: 'DEMO-NDL-001',
    variant_name: 'Chicken Broth',
    size_label: '55 g Pack',
    stockScenario: 'normal',
    units: [
      { key: 'pack', unit_name: 'pack', pieces_per_unit: 6, price: 66.0, is_online_enabled: true },
      { key: 'case', unit_name: 'case', pieces_per_unit: 72, price: 756.0, is_online_enabled: true },
    ],
    procurement: {
      unitKey: 'case',
      orderQty: 14,
      unitCost: 600.0,
      batches: [
        { batch_number: 'DEMO-B2612-NDL01A', expiration_date: '2027-08-31', quantity: 14 },
      ],
    },
  },
  {
    key: 'demo-ndl-002',
    categoryKey: 'noodles-grains',
    brandKey: 'noodle-craft',
    supplierKey: 'archipelago-provisions',
    name: 'Pancit Canton Calamansi',
    description: 'Chewy stir-fry style instant noodles tossed in zesty calamansi soy seasoning.',
    sku: 'DEMO-NDL-002',
    variant_name: 'Calamansi Stir-Fry',
    size_label: '60 g Pack',
    stockScenario: 'normal',
    units: [
      { key: 'pack', unit_name: 'pack', pieces_per_unit: 6, price: 84.0, is_online_enabled: true },
      { key: 'case', unit_name: 'case', pieces_per_unit: 72, price: 972.0, is_online_enabled: true },
    ],
    procurement: {
      unitKey: 'case',
      orderQty: 10,
      unitCost: 780.0,
      batches: [
        { batch_number: 'DEMO-B2612-NDL02A', expiration_date: '2027-09-30', quantity: 10 },
      ],
    },
  },

  // 7. Condiments & Pantry
  {
    key: 'demo-cnd-001',
    categoryKey: 'condiments-pantry',
    brandKey: 'kusina-heritage',
    supplierKey: 'archipelago-provisions',
    name: 'Brewed Soy Sauce',
    description: 'Naturally fermented soy sauce bottled for home cooking and wholesale foodservice.',
    sku: 'DEMO-CND-001',
    variant_name: 'Classic',
    size_label: '385 mL Bottle',
    stockScenario: 'normal',
    units: [
      { key: 'pack', unit_name: 'pack', pieces_per_unit: 6, price: 162.0, is_online_enabled: true },
      { key: 'case', unit_name: 'case', pieces_per_unit: 24, price: 624.0, is_online_enabled: true },
    ],
    procurement: {
      unitKey: 'case',
      orderQty: 10,
      unitCost: 492.0,
      batches: [
        { batch_number: 'DEMO-B2612-CND01A', expiration_date: '2028-02-28', quantity: 10 },
      ],
    },
  },
  {
    key: 'demo-cnd-002',
    categoryKey: 'condiments-pantry',
    brandKey: 'kusina-heritage',
    supplierKey: 'archipelago-provisions',
    name: 'Pure Cane Vinegar',
    description: 'Crisp, naturally fermented sugarcane vinegar suited for dipping and marinades.',
    sku: 'DEMO-CND-002',
    variant_name: 'Natural Fermented',
    size_label: '385 mL Bottle',
    stockScenario: 'low_stock',
    units: [
      { key: 'pack', unit_name: 'pack', pieces_per_unit: 6, price: 132.0, is_online_enabled: true },
      { key: 'case', unit_name: 'case', pieces_per_unit: 24, price: 504.0, is_online_enabled: true },
    ],
    procurement: {
      unitKey: 'pack',
      orderQty: 3,
      unitCost: 102.0,
      batches: [
        { batch_number: 'DEMO-B2612-CND02A', expiration_date: '2028-02-28', quantity: 3 },
      ],
    },
  },
]

export const DEMO_PURCHASE_ORDERS = [
  {
    key: 'po-metro-beverages-initial',
    supplierKey: 'metro-beverages',
    supplier_reference: 'DEMO-SUP-MBT-202612',
    delivery_reference: 'DEMO-DR-MBT-001',
    receive: true,
    productKeys: ['demo-bev-001', 'demo-bev-002'],
    notes: 'Academic demo opening stock delivery — Metro Beverages Trading Co.',
  },
  {
    key: 'po-highland-roasters-initial',
    supplierKey: 'highland-roasters',
    supplier_reference: 'DEMO-SUP-HRD-202612',
    delivery_reference: 'DEMO-DR-HRD-001',
    receive: true,
    productKeys: ['demo-cof-001'],
    notes: 'Academic demo opening stock delivery — Highland Roasters & Dairy Supply.',
  },
  {
    key: 'po-pacific-pantry-initial',
    supplierKey: 'pacific-pantry',
    supplier_reference: 'DEMO-SUP-PPD-202612',
    delivery_reference: 'DEMO-DR-PPD-001',
    receive: true,
    productKeys: ['demo-snk-001', 'demo-snk-002', 'demo-bis-001'],
    notes: 'Academic demo opening stock delivery — Pacific Pantry Distributors.',
  },
  {
    key: 'po-archipelago-provisions-initial',
    supplierKey: 'archipelago-provisions',
    supplier_reference: 'DEMO-SUP-API-202612',
    delivery_reference: 'DEMO-DR-API-001',
    receive: true,
    productKeys: [
      'demo-can-001',
      'demo-can-002',
      'demo-ndl-001',
      'demo-ndl-002',
      'demo-cnd-001',
      'demo-cnd-002',
    ],
    notes: 'Academic demo opening stock delivery — Archipelago Provisions Inc.',
  },
  {
    key: 'po-highland-restock-pending',
    supplierKey: 'highland-roasters',
    supplier_reference: 'DEMO-SUP-HRD-RESTOCK',
    delivery_reference: null,
    receive: false,
    productKeys: ['demo-cof-002'],
    notes: 'Ordered restock PO (awaiting delivery) to demonstrate out-of-stock + inbound PO.',
  },
  {
    key: 'po-pacific-restock-pending',
    supplierKey: 'pacific-pantry',
    supplier_reference: 'DEMO-SUP-PPD-RESTOCK',
    delivery_reference: null,
    receive: false,
    productKeys: ['demo-bis-002'],
    notes: 'Ordered restock PO (awaiting delivery) to demonstrate out-of-stock + inbound PO.',
  },
]

export function summarizeDemoDataset() {
  const scenarioCounts = { normal: 0, low_stock: 0, out_of_stock: 0 }
  let totalReceivedPieces = 0
  let totalReceivedCost = 0
  let pendingRestockCost = 0
  let inventoryBatches = 0
  let totalUnits = 0

  for (const p of DEMO_PRODUCTS) {
    scenarioCounts[p.stockScenario] += 1
    totalUnits += p.units.length
    inventoryBatches += p.procurement.batches.length
    const procUnit = p.units.find((u) => u.key === p.procurement.unitKey)
    const receivedUnits = p.procurement.batches.reduce((sum, b) => sum + b.quantity, 0)
    if (procUnit && receivedUnits > 0) {
      totalReceivedPieces += receivedUnits * procUnit.pieces_per_unit
      totalReceivedCost += receivedUnits * p.procurement.unitCost
    }
    if (p.procurement.pendingOrderOnly) {
      pendingRestockCost += p.procurement.orderQty * p.procurement.unitCost
    }
  }

  const receivedPurchaseOrders = DEMO_PURCHASE_ORDERS.filter((po) => po.receive).length
  const orderedPurchaseOrders = DEMO_PURCHASE_ORDERS.filter((po) => !po.receive).length

  return {
    categories: APPROVED_CATEGORIES.length,
    brands: DEMO_BRANDS.length,
    suppliers: DEMO_SUPPLIERS.length,
    products: DEMO_PRODUCTS.length,
    variants: DEMO_PRODUCTS.length,
    sellingUnits: totalUnits,
    purchaseOrders: DEMO_PURCHASE_ORDERS.length,
    receivedPurchaseOrders,
    orderedPurchaseOrders,
    inventoryBatches,
    scenarioCounts,
    totalReceivedPieces,
    totalReceivedCost: Math.round(totalReceivedCost * 100) / 100,
    pendingRestockCost: Math.round(pendingRestockCost * 100) / 100,
  }
}
