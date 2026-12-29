import { useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { Button } from '../ui/Button.jsx'
import { Input } from '../ui/Input.jsx'
import { Modal } from '../ui/Modal.jsx'
import { useSocket } from '../../hooks/useSocket.js'
import { getPhaseDuration } from '../../utils/pomodoro.js'

const clampValue = (value, maximum) => Math.min(Math.max(Math.round(Number(value) || 0), 1), maximum)

export function SettingsModal() {
  const { state, actions } = useApp()
  const { socket } = useSocket()
  const { settings, settingsModalOpen } = state
  const isInRoom = Boolean(state.room?.code)
  const isRoomCreator = state.room?.creatorId === state.user?.id
  const roomSettings = { ...settings, ...state.room?.timerSettings }
  const [formState, setFormState] = useState(isInRoom ? roomSettings : settings)
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  const handleChange = (event) => {
    const { name, value } = event.target

    setFormState((current) => ({
      ...current,
      [name]: value,
    }))
    setError('')
  }

  const handleSubmit = (event) => {
    event.preventDefault()

    const nextSettings = {
      focusMinutes: clampValue(formState.focusMinutes, 180),
      shortBreakMinutes: clampValue(formState.shortBreakMinutes, 60),
      longBreakMinutes: clampValue(formState.longBreakMinutes, 120),
    }

    if (isInRoom && !isRoomCreator) {
      setError('Only the room creator can change shared timer settings.')
      return
    }

    if (isInRoom) {
      if (!socket?.connected) {
        setError('Reconnect to the room before changing its shared timer settings.')
        return
      }

      const sharedSettings = { ...roomSettings, ...nextSettings }
      const timer = {
        ...state.sharedTimer,
        secondsLeft: getPhaseDuration(state.sharedTimer.phase, sharedSettings),
        lastUpdatedAt: Date.now(),
      }

      setIsSaving(true)
      socket.timeout(8000).emit('update-timer-settings', {
        roomCode: state.room.code,
        settings: sharedSettings,
        timer,
      }, (timeoutError, response) => {
        setIsSaving(false)

        if (timeoutError || !response?.ok) {
          setError(response?.message || 'Shared timer settings could not be saved. Please try again.')
          return
        }

        actions.updateSettings(nextSettings)
        actions.closeSettingsModal()
      })
      return
    }

    actions.updateSettings(nextSettings)
    actions.closeSettingsModal()
  }

  return (
    <Modal
      open={settingsModalOpen}
      onClose={actions.closeSettingsModal}
      title="Global timer settings"
      description={isInRoom
        ? 'Saving these values updates the shared timer for everyone in this room.'
        : 'These values update your Solo Mode timer defaults.'}
      maxWidth="max-w-xl"
    >
      <form className="space-y-4" onSubmit={handleSubmit}>
        <div className="grid gap-4 sm:grid-cols-3">
          <Input
            label="Focus"
            type="number"
            name="focusMinutes"
            min="1"
            max="180"
            value={formState.focusMinutes}
            onChange={handleChange}
          />
          <Input
            label="Short break"
            type="number"
            name="shortBreakMinutes"
            min="1"
            max="60"
            value={formState.shortBreakMinutes}
            onChange={handleChange}
          />
          <Input
            label="Long break"
            type="number"
            name="longBreakMinutes"
            min="1"
            max="120"
            value={formState.longBreakMinutes}
            onChange={handleChange}
          />
        </div>

        <div className="rounded-2xl border border-brand-400/20 bg-brand-400/10 px-4 py-3 text-sm text-brand-50/90">
          Long break is automatically scheduled after 4 completed focus cycles.
        </div>

        {error ? <p className="text-sm text-rose-300">{error}</p> : null}

        <div className="flex justify-end gap-3">
          <Button type="button" variant="secondary" onClick={actions.closeSettingsModal} disabled={isSaving}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSaving}>
            {isSaving ? 'Saving...' : 'Save settings'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}