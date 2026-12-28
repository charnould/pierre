import { CircleAlert } from 'lucide-react'
import { Component, type ErrorInfo, type ReactNode } from 'react'

import { Button } from '@/shared/components/ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/shared/components/ui/empty'

type AppErrorBoundaryProps = {
  children: ReactNode
  resetKey?: string | number
}

type AppErrorBoundaryState = {
  error: Error | null
  lastResetKey?: string | number
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  override state: AppErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): Partial<AppErrorBoundaryState> {
    return { error }
  }

  static getDerivedStateFromProps(
    props: AppErrorBoundaryProps,
    state: AppErrorBoundaryState
  ): Partial<AppErrorBoundaryState> | null {
    if (props.resetKey !== state.lastResetKey) {
      return { error: null, lastResetKey: props.resetKey }
    }
    return null
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[AppErrorBoundary]', error, info.componentStack)
  }

  resetErrorBoundary = () => {
    this.setState({ error: null })
  }

  override render() {
    if (!this.state.error) return this.props.children

    return (
      <div className="bg-background flex h-full min-h-0 w-full flex-1 items-center justify-center">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CircleAlert />
            </EmptyMedia>
            <EmptyTitle>Une erreur est survenue</EmptyTitle>
            <EmptyDescription>
              {this.state.error.message ||
                'L’affichage s’est interrompu. Réessayez, ou relancez l’application si le problème persiste.'}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button type="button" variant="outline" onClick={this.resetErrorBoundary}>
              Réessayer
            </Button>
          </EmptyContent>
        </Empty>
      </div>
    )
  }
}
