import { Server as SocketIOServer } from 'socket.io'
import mongoose from 'mongoose'
import jwt from 'jsonwebtoken'
import Room from './models/Room.js'
import User from './models/User.js'
import { DEFAULT_ROOM_TIMER_SETTINGS, normalizeRoomCode, canAddMember } from './utils/roomUtils.js'

function toId(value) {
  if (!value) return ''
  if (typeof value === 'object') {
    if (value._id && value._id !== value) return String(value._id)
    return String(value)
  }
  return String(value)
}

function parseCookies(cookieHeader = '') {
  if (!cookieHeader) {
    return {}
  }

  return cookieHeader.split(';').reduce((accumulator, pair) => {
    const [rawKey, ...rawValue] = pair.split('=')
    const key = rawKey?.trim()

    if (!key) {
      return accumulator
    }

    accumulator[key] = decodeURIComponent(rawValue.join('=').trim())
    return accumulator
  }, {})
}

function extractSocketToken(socket) {
  const authorization = socket.handshake.headers?.authorization

  if (authorization && authorization.startsWith('Bearer ')) {
    return authorization.slice(7).trim()
  }

  const cookies = parseCookies(socket.handshake.headers?.cookie)

  if (cookies.token) {
    return cookies.token
  }

  return typeof socket.handshake.auth?.token === 'string'
    ? socket.handshake.auth.token
    : ''
}

function resolveRoomCode(socket, payload = {}) {
  return normalizeRoomCode(payload.roomCode || payload.room?.code || payload.code || socket.data.roomCode)
}

async function canAccessRoom(roomCode, userId) {
  if (!roomCode || !userId) {
    return false
  }

  const room = await Room.findOne({
    code: roomCode,
    'members.user': userId,
  }).select('_id').lean()

  return Boolean(room)
}

async function setRoomMemberOnline(roomCode, userId) {
  const result = await Room.updateOne({
    code: roomCode,
    'members.user': userId,
  }, {
    $set: { 'members.$.status': 'online' },
  })

  return result.matchedCount > 0
}

async function joinSocketRoom(socket, payload = {}, eventName = 'unknown', markOnline = false) {
  const roomCode = resolveRoomCode(socket, payload)

  if (!roomCode) {
    return ''
  }

  if (!markOnline && socket.rooms.has(roomCode)) {
    return roomCode
  }

  const hasRoomAccess = markOnline
    ? await setRoomMemberOnline(roomCode, socket.data.userId)
    : await canAccessRoom(roomCode, socket.data.userId)

  if (!hasRoomAccess) {
    console.warn(
      `[Socket] ${eventName}: denied room access for user ${socket.data.userId} to room ${roomCode}`,
    )
    socket.emit('socket-error', {
      event: eventName,
      message: 'Not authorized for this room.',
    })
    return ''
  }

  socket.join(roomCode)
  socket.data.roomCode = roomCode

  return roomCode
}

function normalizeMemberPayload(payload = {}, authenticatedUserId = '') {
  const source = payload.member && typeof payload.member === 'object' ? payload.member : payload
  const id = toId(authenticatedUserId)
  const roomCreatorId = toId(payload.room?.creatorId || payload.room?.creator)

  return {
    id,
    name: String(source.name || source.username || '').trim(),
    email: source.email ? String(source.email) : '',
    avatar: source.avatar ? String(source.avatar) : '',
    role: source.role === 'creator' || (roomCreatorId && roomCreatorId === id) ? 'creator' : 'member',
    status: source.status === 'away' ? 'away' : 'online',
  }
}

const MAX_MESSAGE_LENGTH = 2000

function normalizeMessagePayload(payload = {}) {
  const source = payload.message && typeof payload.message === 'object' ? payload.message : payload
  const messageText = String(source.message || source.text || '').trim().slice(0, MAX_MESSAGE_LENGTH)

  return {
    id: toId(source.id || source._id),
    userId: toId(payload.authenticatedUserId),
    username: String(source.username || source.user?.name || '').trim(),
    avatar: source.avatar ? String(source.avatar) : source.user?.avatar ? String(source.user.avatar) : '',
    message: messageText,
    timestamp: source.timestamp || new Date().toISOString(),
    workFocused: source.workFocused !== false,
  }
}

function normalizeTimerPayload(payload = {}) {
  const source = payload.timer && typeof payload.timer === 'object' ? payload.timer : payload
  const validPhases = new Set(['focus', 'shortBreak', 'longBreak'])
  const phase = validPhases.has(source.phase) ? source.phase : 'focus'

  return {
    phase,
    secondsLeft: Number.isFinite(Number(source.secondsLeft))
      ? Math.min(Math.max(Number(source.secondsLeft), 0), 10800)
      : 1500,
    isRunning: Boolean(source.isRunning),
    startedBy: source.startedBy ? String(source.startedBy) : null,
    cycleCount: Number.isFinite(Number(source.cycleCount)) ? Number(source.cycleCount) : 0,
    lastUpdatedAt: source.lastUpdatedAt || Date.now(),
  }
}

function normalizeTimerSettings(payload = {}) {
  const source = payload.settings && typeof payload.settings === 'object'
    ? payload.settings
    : payload
  const ranges = {
    focusMinutes: [1, 180],
    shortBreakMinutes: [1, 60],
    longBreakMinutes: [1, 120],
    cyclesBeforeLongBreak: [1, 12],
  }
  const settings = {}

  for (const [key, [minimum, maximum]] of Object.entries(ranges)) {
    const value = Number(source[key] ?? DEFAULT_ROOM_TIMER_SETTINGS[key])

    if (!Number.isInteger(value) || value < minimum || value > maximum) {
      return null
    }

    settings[key] = value
  }

  return settings
}

function getTimerDurationSeconds(phase, settings) {
  switch (phase) {
    case 'shortBreak':
      return settings.shortBreakMinutes * 60
    case 'longBreak':
      return settings.longBreakMinutes * 60
    default:
      return settings.focusMinutes * 60
  }
}

function hasRoomSocketForUser(io, roomCode, userId) {
  const roomSockets = io.sockets.adapter.rooms.get(roomCode)

  if (!roomSockets) {
    return false
  }

  for (const socketId of roomSockets) {
    const roomSocket = io.sockets.sockets.get(socketId)
    if (roomSocket && toId(roomSocket.data.userId) === userId) {
      return true
    }
  }

  return false
}

async function deleteRoomIfUnoccupied(io, roomCode) {
  if (io.sockets.adapter.rooms.get(roomCode)?.size) {
    return false
  }

  const result = await Room.deleteOne({
    code: roomCode,
    members: { $not: { $elemMatch: { status: 'online' } } },
  })

  if (result.deletedCount) {
    console.log(`[Room] Deleted empty room ${roomCode}`)
    return true
  }

  return false
}

async function upsertRoomMember(roomCode, memberPayload) {
  const room = await Room.findOne({ code: roomCode })

  if (!room || !memberPayload.id) {
    return null
  }

  const existingMember = room.members.find((member) => toId(member.user) === memberPayload.id)

  if (existingMember) {
    existingMember.role = memberPayload.role || existingMember.role || 'member'
    existingMember.status = memberPayload.status || 'online'
  } else {
    if (!canAddMember(room)) {
      return null
    }

    room.members.push({
      user: memberPayload.id,
      role: memberPayload.role || 'member',
      status: memberPayload.status || 'online',
    })
  }

  await room.save()

  return memberPayload
}

async function removeRoomMember(roomCode, memberId) {
  if (!memberId) {
    return false
  }

  const result = await Room.updateOne(
    { code: roomCode, members: { $elemMatch: { user: memberId, status: 'away' } } },
    { $pull: { members: { user: memberId, status: 'away' } } },
  )

  return result.modifiedCount > 0
}

async function setMemberStatus(roomCode, memberId, status) {
  if (!memberId) {
    return null
  }

  const room = await Room.findOneAndUpdate(
    { code: roomCode, 'members.user': memberId },
    { $set: { 'members.$.status': status } },
    { new: true, projection: { 'members.$': 1 } },
  )
    .populate('members.user', 'name email avatar')
    .lean()
  const member = room?.members?.[0]

  if (!member?.user) {
    return null
  }

  return {
    id: toId(member.user),
    name: member.user.name || '',
    email: member.user.email || '',
    avatar: member.user.avatar || '',
    role: member.role,
    status: member.status,
  }
}

async function saveRoomMessage(roomCode, messagePayload) {
  if (!messagePayload.userId || !messagePayload.message) {
    return null
  }

  const messageId = new mongoose.Types.ObjectId()
  const timestamp = new Date()
  const user = await User.findById(messagePayload.userId).select('name avatar').lean()
  const updateResult = await Room.updateOne(
    { code: roomCode },
    {
      $push: {
        messages: {
          _id: messageId,
          user: messagePayload.userId,
          message: messagePayload.message,
          workFocused: messagePayload.workFocused,
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      },
    },
  )

  if (!updateResult.matchedCount) {
    return null
  }

  return {
    id: messageId.toString(),
    userId: messagePayload.userId,
    username: user?.name || messagePayload.username,
    avatar: user?.avatar || messagePayload.avatar,
    message: messagePayload.message,
    timestamp,
    workFocused: messagePayload.workFocused,
  }
}

function normalizeTaskList(room) {
  return (room.tasks || []).map((task) => ({
    id: task._id.toString(),
    title: task.title,
    assignedToId: task.assignedTo?._id?.toString() || null,
    assignedToName: task.assignedTo?.name || null,
    completed: Boolean(task.completed),
    completedBy: task.completedBy?.name || null,
    updatedAt: task.updatedAt,
  }))
}

async function broadcastRoomTasks(io, roomCode) {
  const room = await Room.findOne({ code: roomCode })
    .select('tasks')
    .populate('tasks.assignedTo', 'name')
    .populate('tasks.completedBy', 'name')
    .lean()

  if (!room) {
    return
  }

  io.to(roomCode).emit('task-update', {
    roomCode,
    tasks: normalizeTaskList(room),
  })
}

async function applyTaskUpdate(roomCode, payload, userId) {
  const action = payload.action
  const taskPayload = payload.task || {}

  if (action === 'create') {
    if (!taskPayload.title || !taskPayload.assignedToId) {
      return false
    }

    const now = new Date()
    const result = await Room.updateOne(
      { code: roomCode, 'members.user': userId },
      {
        $push: {
          tasks: {
            title: String(taskPayload.title).trim().slice(0, 200),
            assignedTo: taskPayload.assignedToId,
            completed: false,
            createdAt: now,
            updatedAt: now,
          },
        },
      },
    )
    return result.matchedCount > 0
  }

  if (action === 'toggle') {
    const taskId = toId(taskPayload.id)

    if (!taskId) {
      return false
    }

    const nextCompleted = Boolean(taskPayload.completed)
    const result = await Room.updateOne(
      { code: roomCode, 'tasks._id': taskId },
      {
        $set: {
          'tasks.$.completed': nextCompleted,
          'tasks.$.completedBy': nextCompleted ? userId : null,
          'tasks.$.updatedAt': new Date(),
        },
      },
    )
    return result.matchedCount > 0
  }

  if (action === 'delete') {
    const taskId = toId(payload.taskId || taskPayload.id)

    if (!taskId) {
      return false
    }

    const result = await Room.updateOne(
      { code: roomCode },
      { $pull: { tasks: { _id: taskId } } },
    )
    return result.modifiedCount > 0
  }

  return false
}

async function updateRoomTimer(roomCode, timerPayload, userId, timerSettings = null) {
  const updates = {
    'sharedTimer.phase': timerPayload.phase,
    'sharedTimer.secondsLeft': timerPayload.secondsLeft,
    'sharedTimer.isRunning': timerPayload.isRunning,
    'sharedTimer.startedBy': timerPayload.startedBy || null,
    'sharedTimer.cycleCount': timerPayload.cycleCount,
    'sharedTimer.lastUpdatedAt': timerPayload.lastUpdatedAt,
    'members.$.status': 'online',
  }

  if (timerSettings) {
    Object.entries(timerSettings).forEach(([key, value]) => {
      updates[`timerSettings.${key}`] = value
    })
  }

  const result = await Room.updateOne(
    { code: roomCode, creator: userId, 'members.user': userId },
    { $set: updates },
  )

  return result.matchedCount > 0
}

function handleSocketError(eventName, error) {
  console.error(`Socket event ${eventName} failed:`, error)
}

// Minimal in-memory token bucket to stop a single socket from flooding a
// room with messages. Not a substitute for infra-level rate limiting, but
// enough to blunt an accidental (or malicious) tight loop from one client.
const CHAT_RATE_LIMIT_MAX = 10
const CHAT_RATE_LIMIT_WINDOW_MS = 10000

function isChatRateLimited(socket) {
  const now = Date.now()
  const bucket = socket.data.chatTimestamps || []
  const recent = bucket.filter((ts) => now - ts < CHAT_RATE_LIMIT_WINDOW_MS)

  if (recent.length >= CHAT_RATE_LIMIT_MAX) {
    socket.data.chatTimestamps = recent
    return true
  }

  recent.push(now)
  socket.data.chatTimestamps = recent
  return false
}

export function initializeSocket(server, { origin = 'http://localhost:5173' } = {}) {
  // Normalize origin to handle function, array, or string
  const corsOrigin = typeof origin === 'function' ? origin : (Array.isArray(origin) ? origin : [origin]);
  
  const io = new SocketIOServer(server, {
    cors: {
      origin: corsOrigin,
      credentials: true,
      methods: ['GET', 'POST'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    },
    transports: ['websocket', 'polling'],
    pingInterval: 25000,
    pingTimeout: 20000,
  })

  io.use(async (socket, next) => {
    try {
      const token = extractSocketToken(socket)

      if (!token) {
        return next(new Error('UNAUTHORIZED'))
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET)
      const user = await User.findById(decoded.id).select('_id')

      if (!user) {
        return next(new Error('UNAUTHORIZED'))
      }

      socket.data.userId = user._id.toString()
      return next()
    } catch {
      return next(new Error('UNAUTHORIZED'))
    }
  })

  io.on('connection', (socket) => {
    console.log(`[Socket] Authenticated connection: ${socket.id} (user: ${socket.data.userId})`)

    socket.on('create-room', async (payload = {}) => {
      const roomCode = await joinSocketRoom(socket, payload, 'create-room')

      if (!roomCode) {
        return
      }

      console.log(`[Socket] create-room: user ${socket.data.userId} joined room ${roomCode}, socket: ${socket.id}`)
    })

    socket.on('join-room', async (payload = {}) => {
      const roomCode = await joinSocketRoom(socket, payload, 'join-room', true)

      if (roomCode) {
        console.log(`[Socket] join-room: user ${socket.data.userId} joined room ${roomCode}, socket: ${socket.id}`)
      }

      if (!roomCode) return

      try {
        // Send initial member list to the joining user
        const room = await Room.findOne({ code: roomCode })
          .select('members')
          .populate('members.user', 'name email avatar')
          .lean()
        if (room && room.members.length > 0) {
          // Send all members of the room to the joining user, not just connected ones
          const membersList = room.members
            .filter((m) => m.user)
            .map((m) => ({
              id: toId(m.user),
              name: m.user.name || '',
              email: m.user.email || '',
              avatar: m.user.avatar || '',
              role: m.role,
              status: m.status,
            }))
          
          console.log(`[Socket] Sending initial member list to ${socket.data.userId} in room ${roomCode}`)
          socket.emit('initial-member-list', {
            roomCode,
            members: membersList,
          })

          // Broadcast member-joined to OTHER sockets in the room so existing
          // members see the new joiner in real time. Skip the broadcast if
          // the member was already online (reconnection case) to avoid
          // duplicate "X joined" notifications.
          const joiner = membersList.find((m) => m.id === socket.data.userId)
          if (joiner) {
            io.to(roomCode).emit('member-status', {
              roomCode,
              member: joiner,
              senderId: socket.data.userId,
            })

            // Only check if there are OTHER sockets for this user already in the room
            // (i.e., this is a genuine reconnect, not a first join)
            const roomSockets = io.sockets.adapter.rooms.get(roomCode)
            let userAlreadyInRoom = false
            if (roomSockets) {
              for (const sid of roomSockets) {
                if (sid === socket.id) continue
                const s = io.sockets.sockets.get(sid)
                if (s && toId(s.data.userId) === socket.data.userId) {
                  userAlreadyInRoom = true
                  break
                }
              }
            }

            if (!userAlreadyInRoom) {
              console.log(`[Socket] Broadcasting member-joined for ${joiner.name} to room ${roomCode}`)
              socket.to(roomCode).emit('member-joined', {
                roomCode,
                member: joiner,
                senderId: socket.data.userId,
              })
            } else {
              console.log(`[Socket] Skipping member-joined broadcast for ${joiner.name} (reconnect, already in room ${roomCode})`)
            }
          }
        }
      } catch (error) {
        console.error(`[Socket] Error handling join-room:`, error)
      }
    })

    // NOTE: The 'member-joined' broadcast is already handled inside the
    // 'join-room' handler above. A separate 'member-joined' listener is
    // kept only for explicit client-side member announcements (e.g. after
    // reconnection). It updates the DB but does NOT re-broadcast to avoid
    // duplicate notifications.
    socket.on('member-joined', async (payload = {}) => {
      try {
        const roomCode = resolveRoomCode(socket, payload)

        if (!roomCode) {
          console.warn(`[Socket] member-joined: invalid room code`)
          return
        }

        // Only upsert the member record in the DB; skip the broadcast
        // because join-room already emitted member-joined to the room.
        const member = normalizeMemberPayload(payload, socket.data.userId)

        if (!member.id) {
          console.warn(`[Socket] member-joined: invalid member id`)
          return
        }

        await upsertRoomMember(roomCode, member)
        console.log(`[Socket] member-joined (upsert only, no broadcast): ${member.name} in room ${roomCode}`)
      } catch (error) {
        handleSocketError('member-joined', error)
        socket.emit('socket-error', {
          event: 'member-joined',
          message: 'Failed to process member join.',
        })
      }
    })

    socket.on('member-left', async (payload = {}) => {
      try {
        // Resolve room code WITHOUT re-joining the socket room — the user
        // is leaving, so calling joinSocketRoom() here was incorrect: it
        // would re-add the socket to the room right before the leave.
        const roomCode = resolveRoomCode(socket, payload)

        if (!roomCode) {
          return
        }

        const memberId = toId(socket.data.userId)

        if (!memberId) {
          return
        }

        socket.leave(roomCode)
        socket.data.roomCode = ''

        if (!hasRoomSocketForUser(io, roomCode, memberId)) {
          await Room.updateOne(
            { code: roomCode, 'members.user': memberId },
            { $set: { 'members.$.status': 'away' } },
          )
          const updated = await removeRoomMember(roomCode, memberId)

          if (updated) {
            console.log(`[Broadcast] User (ID: ${memberId}) left room "${roomCode}"`)
            io.to(roomCode).emit('member-left', {
              roomCode,
              memberId,
              senderId: socket.data.userId,
            })
          }
        }

        await deleteRoomIfUnoccupied(io, roomCode)
      } catch (error) {
        handleSocketError('member-left', error)
        socket.emit('socket-error', {
          event: 'member-left',
          message: 'Failed to process member leave.',
        })
      }
    })

    socket.on('chat-message', async (payload = {}, acknowledge) => {
      const respond = typeof acknowledge === 'function' ? acknowledge : () => {}
      const failMessage = (message) => {
        socket.emit('socket-error', {
          event: 'chat-message',
          message,
        })
        respond({ ok: false, message })
      }

      try {
        if (isChatRateLimited(socket)) {
          failMessage('You are sending messages too quickly. Please slow down.')
          return
        }

        const roomCode = await joinSocketRoom(socket, payload, 'chat-message')

        if (!roomCode) {
          failMessage('Could not join the room. Try again before sending.')
          return
        }

        const message = normalizeMessagePayload({ ...payload, authenticatedUserId: socket.data.userId })

        if (!message.userId || !message.message) {
          failMessage('Enter a message before sending.')
          return
        }

        const savedMessage = await saveRoomMessage(roomCode, message)

        if (savedMessage) {
          io.to(roomCode).emit('chat-message', {
            roomCode,
            message: savedMessage,
            senderId: socket.data.userId,
          })
          respond({ ok: true })
          return
        }

        failMessage('Message could not be saved. Please try again.')
      } catch (error) {
        handleSocketError('chat-message', error)
        failMessage('Failed to send message.')
      }
    })

    socket.on('task-update', async (payload = {}) => {
      try {
        const roomCode = await joinSocketRoom(socket, payload, 'task-update')

        if (!roomCode) {
          return
        }

        await applyTaskUpdate(roomCode, payload, socket.data.userId)
        await broadcastRoomTasks(io, roomCode)
      } catch (error) {
        handleSocketError('task-update', error)
        socket.emit('socket-error', {
          event: 'task-update',
          message: 'Failed to update task.',
        })
      }
    })

    socket.on('start-timer', async (payload = {}) => {
      try {
        const roomCode = resolveRoomCode(socket, payload)
        if (!roomCode) {
          return
        }

        const timer = normalizeTimerPayload(payload)
        const updated = await updateRoomTimer(roomCode, timer, socket.data.userId)

        if (!updated) {
          socket.emit('socket-error', {
            event: 'start-timer',
            message: 'Only the room creator can control the shared timer.',
          })
          return
        }

        socket.join(roomCode)
        socket.data.roomCode = roomCode
        io.to(roomCode).emit('start-timer', {
          roomCode,
          timer,
          senderId: socket.data.userId,
        })
      } catch (error) {
        handleSocketError('start-timer', error)
      }
    })

    socket.on('sync-timer', async (payload = {}) => {
      try {
        const roomCode = resolveRoomCode(socket, payload)
        if (!roomCode) {
          return
        }

        const timer = normalizeTimerPayload(payload)
        const updated = await updateRoomTimer(roomCode, timer, socket.data.userId)

        if (!updated) {
          socket.emit('socket-error', {
            event: 'sync-timer',
            message: 'Only the room creator can control the shared timer.',
          })
          return
        }

        socket.join(roomCode)
        socket.data.roomCode = roomCode
        io.to(roomCode).emit('sync-timer', {
          roomCode,
          timer,
          senderId: socket.data.userId,
        })
      } catch (error) {
        handleSocketError('sync-timer', error)
      }
    })

    socket.on('update-timer-settings', async (payload = {}, acknowledge) => {
      const respond = typeof acknowledge === 'function' ? acknowledge : () => {}

      try {
        const roomCode = resolveRoomCode(socket, payload)
        const settings = normalizeTimerSettings(payload)

        if (!roomCode || !settings) {
          respond({ ok: false, message: 'Invalid room or timer settings.' })
          return
        }

        const timer = normalizeTimerPayload(payload)
        timer.secondsLeft = getTimerDurationSeconds(timer.phase, settings)
        timer.lastUpdatedAt = Date.now()

        const updated = await updateRoomTimer(roomCode, timer, socket.data.userId, settings)

        if (!updated) {
          respond({ ok: false, message: 'Only the room creator can change shared timer settings.' })
          return
        }

        socket.join(roomCode)
        socket.data.roomCode = roomCode
        io.to(roomCode).emit('timer-settings-updated', {
          roomCode,
          settings,
          timer,
          senderId: socket.data.userId,
        })
        respond({ ok: true })
      } catch (error) {
        handleSocketError('update-timer-settings', error)
        respond({ ok: false, message: 'Could not update shared timer settings.' })
      }
    })

    socket.on('disconnect', async () => {
      console.log(`[Socket] Disconnected: ${socket.id} (user: ${socket.data.userId})`)
      const roomCode = normalizeRoomCode(socket.data.roomCode)
      const memberId = toId(socket.data.userId)

      if (!roomCode || !memberId) {
        return
      }

      if (hasRoomSocketForUser(io, roomCode, memberId)) {
        console.log(`[Socket] User ${memberId} remains connected in room ${roomCode}; skipping 'away' status.`)
        return
      }

      try {
        const updatedMember = await setMemberStatus(roomCode, memberId, 'away')

        if (updatedMember) {
          io.to(roomCode).emit('member-status', {
            roomCode,
            member: updatedMember,
            senderId: memberId,
          })

        }

        await deleteRoomIfUnoccupied(io, roomCode)
      } catch (error) {
        handleSocketError('disconnect', error)
      }
    })
  })

  return io
}
