import type { Lang } from './types';
import { DICTIONARY } from './dictionaries';

type Dict = Record<string, [string, string, string]>; // [en, hinglish, hi]

const DICT: Dict = {
  dashboard: ['Dashboard', 'Dashboard', 'डैशबोर्ड'],
  inventory: ['Inventory', 'Inventory', 'स्टॉक'],
  godown: ['Warehouse', 'Godown', 'गोदाम'],
  orders: ['Orders', 'Orders', 'ऑर्डर'],
  customers: ['Customers', 'Customers', 'ग्राहक'],
  khata: ['Ledger', 'Khata', 'खाता'],
  hisaab: ['Daily Summary', 'Daily Hisaab', 'रोज़ का हिसाब'],
  agencies: ['Suppliers', 'Agencies', 'एजेंसी'],
  pending: ['Pending Approvals', 'Pending Hisaab', 'पेंडिंग हिसाब'],
  deadStock: ['Dead Stock', 'Dead Stock', 'डेड स्टॉक'],
  reports: ['Reports', 'Reports', 'रिपोर्ट'],
  staff: ['Staff', 'Staff', 'स्टाफ'],
  profile: ['Shop Profile', 'Shop Profile', 'दुकान प्रोफ़ाइल'],
  logout: ['Logout', 'Logout', 'लॉगआउट'],
  search: ['Search items, brands…', 'Item ya brand search karein…', 'आइटम या ब्रांड खोजें…'],
  addItem: ['Add Item', 'Naya Item', 'नया आइटम'],
  stockIn: ['Stock In', 'Naya Maal', 'माल आया'],
  stockOut: ['Stock Out', 'Stock Out', 'स्टॉक गया'],
  lowStock: ['Low Stock', 'Low Stock', 'कम स्टॉक'],
  outOfStock: ['Out of Stock', 'Out of Stock', 'स्टॉक खत्म'],
  allCategories: ['All Categories', 'Sab Categories', 'सभी श्रेणियाँ'],
  categories: ['Categories', 'Categories', 'श्रेणियाँ'],
  totalItems: ['Total Items', 'Total Items', 'कुल आइटम'],
  godownValue: ['Inventory Value', 'Godown Value', 'गोदाम कीमत'],
  todayStockIn: ["Today's Stock In", 'Aaj ka Stock In', 'आज का माल आया'],
  todayStockOut: ["Today's Stock Out", 'Aaj ka Stock Out', 'आज का स्टॉक गया'],
  agencyPayable: ['Agency Payable', 'Agency Payable', 'एजेंसी बाकी'],
  pendingOrders: ['Pending Orders', 'Pending Orders', 'पेंडिंग ऑर्डर'],
  todayOrders: ["Today's Orders", 'Aaj ke Orders', 'आज के ऑर्डर'],
  completedToday: ['Completed Today', 'Aaj Complete Hue', 'आज पूरे हुए'],
  totalKhata: ['Total Ledger', 'Total Khata', 'कुल खाता'],
  salesTrend: ['Sales Trend', 'Sales Trend', 'बिक्री रुझान'],
  activityFeed: ["Today's Activity", 'Aaj ki Activity', 'आज की गतिविधि'],
  lowStockAlerts: ['Low Stock Alerts', 'Low Stock Alerts', 'कम स्टॉक चेतावनी'],
  topCustomers: ['Top Buying Customers', 'Top Customers', 'टॉप ग्राहक'],
  overduePayments: ['Longest Overdue', 'Sabse Purana Udhaar', 'सबसे पुराना उधार'],
  save: ['Save', 'Save', 'सेव'],
  cancel: ['Cancel', 'Cancel', 'रद्द करें'],
  delete: ['Delete', 'Delete', 'हटाएं'],
  edit: ['Edit', 'Edit', 'बदलें'],
  add: ['Add', 'Add', 'जोड़ें'],
  confirmDelete: ['Are you sure? This cannot be undone.', 'Pakka? Ye wapas nahi aayega.', 'क्या आप निश्चित हैं? यह वापस नहीं होगा।'],
  accountSuspended: ['Account Suspended', 'Account Suspended', 'खाता निलंबित'],
  contactSupport: ['Contact Support', 'Support se sampark karein', 'सहायता से संपर्क करें'],
  placeOrder: ['Create Manual Order', 'Naya Order', 'नया ऑर्डर'],
  markSeen: ['Mark Seen', 'Seen karein', 'देखा गया'],
  markPacked: ['Mark Packed', 'Packed karein', 'पैक हुआ'],
  outForDelivery: ['Out for Delivery', 'Delivery pe bhejein', 'डिलीवरी के लिए'],
  readyForPickup: ['Ready for Pickup', 'Pickup ke liye ready', 'पिकअप के लिए'],
  completeOrder: ['Complete / Settle', 'Complete karein', 'पूरा करें'],
  delivered: ['Delivered', 'Delivered', 'डिलीवर हो गया'],
  paymentMode: ['Payment Mode', 'Payment Mode', 'भुगतान तरीका'],
  cash: ['Cash', 'Cash', 'नकद'],
  upi: ['UPI', 'UPI', 'UPI'],
  khataCredit: ['Credit Ledger', 'Khata (Udhaar)', 'खाता (उधार)'],
  split: ['Split Payment', 'Split Payment', 'विभाजित भुगतान'],
  addKhataEntry: ['Add Ledger Entry', 'Khata Entry Darj karein', 'खाता प्रविष्टि जोड़ें'],
  udhaar: ['Debit (Credit Due)', 'Udhaar', 'उधार'],
  paymentReceived: ['Payment Received', 'Payment Aaya', 'भुगतान मिला'],
  statement: ['Statement PDF', 'Statement PDF', 'स्टेटमेंट PDF'],
  whatsappReminder: ['WhatsApp Reminder', 'WhatsApp Reminder', 'व्हाट्सएप रिमाइंडर'],
  submitPayment: ['Submit Payment', 'Payment Karein', 'भुगतान करें'],
  approve: ['Approve', 'Approve', 'स्वीकृत'],
  reject: ['Reject', 'Reject', 'अस्वीकृत'],
  addStaff: ['Add Staff', 'Staff Add Karein', 'स्टाफ जोड़ें'],
  permissions: ['Permissions', 'Permissions', 'अनुमतियाँ'],
  login: ['Login', 'Login', 'लॉगिन'],
  register: ['Register Store', 'Dukan Register Karein', 'दुकान पंजीकृत करें'],
};

export function t(key: string, lang: Lang): string {
  if (DICTIONARY[lang]?.[key]) {
    return DICTIONARY[lang][key];
  }
  if (DICTIONARY[lang]?.[`nav.${key}`]) {
    return DICTIONARY[lang][`nav.${key}`];
  }
  const entry = DICT[key];
  if (!entry) return DICTIONARY.en[key] ?? key;
  const idx = lang === 'en' ? 0 : lang === 'hinglish' ? 1 : 2;
  return entry[idx] ?? entry[0];
}
