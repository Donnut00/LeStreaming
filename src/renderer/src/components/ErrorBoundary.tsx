import { Component, type ErrorInfo, type ReactNode } from 'react'
import { it } from '@shared/i18n/it'

interface Props {
  children: ReactNode
}

interface State {
  hasError: boolean
  message: string
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('ErrorBoundary caught:', error, info.componentStack)
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-bg p-8 text-center">
          <div className="max-w-lg rounded-2xl bg-surface p-8 shadow-xl">
            <h1 className="mb-3 text-2xl font-bold text-text-primary">{it.errors.genericTitle}</h1>
            <p className="mb-6 text-text-muted">{this.state.message || it.errors.genericBody}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-xl bg-accent px-6 py-3 font-semibold text-white transition hover:bg-accent-hover"
            >
              {it.errors.reload}
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
