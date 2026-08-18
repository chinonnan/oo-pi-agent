'use client'

import { createCache, StyleProvider } from '@ant-design/cssinjs'
import { useMemo } from 'react'
import { ConfigProvider, theme as antdTheme } from 'antd'
import zhCN from 'antd/locale/zh_CN'

export type ThemeMode = 'light' | 'dark'

export type AntProviderProps = {
  children: React.ReactNode
  popupContainer?: HTMLElement | null
  styleContainer?: ShadowRoot | null
  theme?: ThemeMode
}

export function AntProvider({ children, popupContainer, styleContainer, theme = 'light' }: AntProviderProps) {
  const styleCache = useMemo(
    () => styleContainer ? createCache() : undefined,
    [styleContainer],
  )

  const configProvider = (
    <ConfigProvider
      locale={zhCN}
      getPopupContainer={popupContainer ? () => popupContainer : undefined}
      getTargetContainer={popupContainer ? () => popupContainer : undefined}
      theme={{
        algorithm: theme === 'dark' ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: {
          colorPrimary: '#3568e8',
          colorInfo: '#3568e8',
          borderRadius: 14,
          fontFamily: '"Microsoft YaHei", "PingFang SC", Arial, sans-serif',
        },
      }}
    >
      {children}
    </ConfigProvider>
  )

  return styleContainer ? (
    <StyleProvider container={styleContainer} cache={styleCache}>
      {configProvider}
    </StyleProvider>
  ) : configProvider
}
