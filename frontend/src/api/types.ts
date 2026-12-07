export type Unit = 'pcs' | 'kg'
export type OrderStatus = 'new' | 'confirmed' | 'baking' | 'ready' | 'completed' | 'cancelled'
export type Fulfillment = 'pickup' | 'delivery'

export interface Art {
  kind: string
  bg?: string
  [key: string]: unknown
}

export interface Category {
  id: number
  slug: string
  name: string
  sort: number
}

export interface Product {
  id: number
  slug: string
  category_id: number
  category_slug: string
  name: string
  description: string
  composition: string
  unit: Unit
  price: number
  weight: string | null
  lead_days: number
  tags: string[]
  art: Art
  image_url: string | null
  is_available: boolean
  is_demo: boolean
  sort: number
}

export interface Option {
  id: string
  label: string
  extra_per_kg?: number
  price?: number
  color?: string
  style?: string
  glaze?: string
}

export interface SizeOption {
  id: string
  label: string
  weight: number
  serves: string
  tiers: number
}

export interface ConstructorConfig {
  base_per_kg: number
  lead_days: number
  inscription_price: number
  inscription_max: number
  sizes: SizeOption[]
  sponges: Option[]
  fillings: Option[]
  coatings: Option[]
  decor: Option[]
}

export interface Shop {
  name: string
  tagline: string
  city: string
  address: string
  district: string
  telegram: string
  map_url: string
  hours: string | null
  phone: string | null
}

export interface AppConfig {
  mode: 'demo' | 'production'
  shop: Shop
  time_slots: string[]
  kg_options: number[]
  booking_window_days: number
  constructor: ConstructorConfig
  statuses: Record<OrderStatus, string>
  today: string
  delivery_enabled: boolean
  accepting_orders: boolean
}

export interface Me {
  id: number
  first_name: string
  username: string | null
  is_admin: boolean
  via_telegram: boolean
}

export interface CustomCake {
  size: string
  sponge: string
  filling: string
  coating: string
  decor: string[]
  inscription: string
}

export interface OrderItemIn {
  product_id?: number
  quantity: number
  weight_kg?: number
  custom?: CustomCake
}

export interface OrderIn {
  idempotency_key: string
  customer_name: string
  phone: string
  fulfillment: Fulfillment
  address?: string | null
  ready_date: string
  time_slot: string
  comment: string
  items: OrderItemIn[]
}

export interface OrderItem {
  id: number
  product_id: number | null
  kind: 'product' | 'custom'
  title: string
  details: string
  unit_price: number
  quantity: number
  weight_kg: number | null
  line_total: number
  options: Record<string, unknown>
}

export interface Order {
  id: number
  number: string
  status: OrderStatus
  status_label: string
  customer_name: string
  phone: string
  fulfillment: Fulfillment
  address: string | null
  ready_date: string
  time_slot: string
  comment: string
  total: number
  is_demo: boolean
  created_at: string
  items: OrderItem[]
  events: { status: OrderStatus; created_at: string }[]
}

export interface AdminOrder extends Order {
  user_id: number
  username: string | null
}

export interface ProductInput {
  category_id: number
  name: string
  description?: string
  composition?: string
  unit?: Unit
  price: number
  weight?: string | null
  lead_days?: number
  tags?: string[]
  image_url?: string | null
  is_available?: boolean
  art?: Art
}

export interface Stats {
  orders_total: number
  orders_today: number
  active: number
  new: number
  revenue: number
  avg_check: number
  by_status: Record<OrderStatus, number>
  per_day: { date: string; count: number }[]
  top_products: { title: string; qty: number }[]
  products_total: number
  products_unavailable: number
  users_total: number
}

export interface ShopSettings {
  delivery_enabled: boolean
  accepting_orders: boolean
}

export interface Api {
  mode: 'http' | 'mock'
  config(): Promise<AppConfig>
  me(): Promise<Me>
  categories(): Promise<Category[]>
  products(params?: { category?: string; q?: string }): Promise<Product[]>
  product(id: number | string): Promise<Product>
  createOrder(data: OrderIn): Promise<Order>
  myOrders(): Promise<Order[]>
  order(id: number): Promise<Order>
  cancelOrder(id: number): Promise<Order>
  admin: {
    orders(params?: { status?: string; q?: string }): Promise<AdminOrder[]>
    order(id: number): Promise<AdminOrder>
    setStatus(id: number, status: OrderStatus): Promise<AdminOrder>
    products(): Promise<Product[]>
    createProduct(data: ProductInput): Promise<Product>
    updateProduct(id: number, data: Partial<ProductInput>): Promise<Product>
    deleteProduct(id: number): Promise<void>
    upload(file: File): Promise<{ url: string }>
    stats(): Promise<Stats>
    settings(): Promise<ShopSettings>
    patchSettings(data: Partial<ShopSettings>): Promise<ShopSettings>
  }
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message)
  }
}
