import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { backButton } from './telegram'

const ROOTS = ['/', '/catalog', '/constructor', '/cart', '/orders']

/** Нативная кнопка «Назад» Telegram на вложенных экранах. */
export function useTelegramBack() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    const isRoot = ROOTS.includes(pathname)
    const handler = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate(pathname.startsWith('/admin/') ? '/admin' : '/'))
    return backButton(!isRoot, handler)
  }, [pathname, navigate])
}
