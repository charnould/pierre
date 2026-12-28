import { toast } from '@/shared/components/ui/toast'
import { ipcErrorMessage, isIpcData } from '@/shared/lib/ipc-error'
import type { IpcDataResult } from '@/shared/types/window-api'

export async function runIpcMutation<T>(
  invoke: () => Promise<IpcDataResult<T>>,
  options: {
    errorFallback: string
    successTitle?: string
    onSuccess?: (data: T) => void | Promise<void>
  }
): Promise<T | null> {
  const res = await invoke()
  const err = ipcErrorMessage(res, options.errorFallback)
  if (err || !isIpcData(res)) {
    toast.add({ title: err ?? options.errorFallback, type: 'error' })
    return null
  }
  if (options.successTitle) toast.add({ title: options.successTitle, type: 'success' })
  await options.onSuccess?.(res.data)
  return res.data
}
