import { motion } from 'framer-motion'
import { lazy, Suspense } from 'react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { BottomNav } from '@/components/BottomNav'
import { Toaster } from '@/components/toast'
import { Skeleton } from '@/components/ui'
import { useThemeSync } from '@/lib/theme'
import { useTelegramBack } from '@/lib/useBack'
import Home from '@/pages/Home'
import Catalog from '@/pages/Catalog'
import ProductPage from '@/pages/Product'
import Constructor from '@/pages/Constructor'
import Cart from '@/pages/Cart'
import Checkout from '@/pages/Checkout'
import Orders from '@/pages/Orders'
import OrderDetail from '@/pages/OrderDetail'
import About from '@/pages/About'

const AdminLayout = lazy(() => import('@/pages/admin/AdminLayout'))
const AdminOrders = lazy(() => import('@/pages/admin/AdminOrders'))
const AdminOrderDetail = lazy(() => import('@/pages/admin/AdminOrderDetail'))
const AdminProducts = lazy(() => import('@/pages/admin/AdminProducts'))
const AdminProductForm = lazy(() => import('@/pages/admin/AdminProductForm'))
const AdminStats = lazy(() => import('@/pages/admin/AdminStats'))
const AdminSettings = lazy(() => import('@/pages/admin/AdminSettings'))

const NAV_ROUTES = ['/', '/catalog', '/constructor', '/cart', '/orders']

function NotFound() {
  return <div className="pt-24 text-center text-sub">Страница не найдена</div>
}

export default function App() {
  useThemeSync()
  useTelegramBack()
  const location = useLocation()
  const showNav = NAV_ROUTES.includes(location.pathname)
  const section = location.pathname.startsWith('/admin') ? 'admin' : location.pathname

  return (
    <div className="mx-auto min-h-[100dvh] max-w-md">
      <Toaster />
      {/* Анимация только появления: без удержания «уходящего» экрана (оно ломало редиректы). */}
      <motion.main
          key={section}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.2, 0.7, 0.2, 1] }}
          className={showNav ? 'px-5 pb-24' : 'px-5'}
        >
          <Suspense fallback={<div className="pt-16"><Skeleton className="h-40" /></div>}>
            <Routes location={location}>
              <Route path="/" element={<Home />} />
              <Route path="/catalog" element={<Catalog />} />
              <Route path="/product/:id" element={<ProductPage />} />
              <Route path="/constructor" element={<Constructor />} />
              <Route path="/cart" element={<Cart />} />
              <Route path="/checkout" element={<Checkout />} />
              <Route path="/orders" element={<Orders />} />
              <Route path="/orders/:id" element={<OrderDetail />} />
              <Route path="/about" element={<About />} />
              <Route path="/admin" element={<AdminLayout />}>
                <Route index element={<AdminOrders />} />
                <Route path="orders/:id" element={<AdminOrderDetail />} />
                <Route path="products" element={<AdminProducts />} />
                <Route path="products/:id" element={<AdminProductForm />} />
                <Route path="stats" element={<AdminStats />} />
                <Route path="settings" element={<AdminSettings />} />
              </Route>
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </motion.main>
      {showNav && <BottomNav />}
    </div>
  )
}
