import Room from '../models/Room.js'
import {
  generateRoomCode,
  normalizeRoomCode,
  parseMaxMembers,
  MIN_ROOM_MEMBERS,
  MAX_ROOM_MEMBERS,
  serializeRoomBundle,
  toId,
} from '../utils/roomUtils.js'

const ROOM_CODE_ATTEMPTS = 20

const isDuplicateRoomCodeError = (error) => error?.code === 11000 || error?.codeName === 'DuplicateKey'

const resolveRoomUser = async (req) => req.user || null

const createRoomDocument = async ({ roomName, maxMembers, user }) => {
  const limit = parseMaxMembers(maxMembers)

  if (!limit) {
    const error = new Error(`Member limit must be between ${MIN_ROOM_MEMBERS} and ${MAX_ROOM_MEMBERS}.`)
    error.statusCode = 400
    throw error
  }

  let candidateCode = ''

  for (let attempt = 0; attempt < ROOM_CODE_ATTEMPTS; attempt += 1) {
    if (!candidateCode) candidateCode = generateRoomCode()

    try {
      const trimmedRoomName = String(roomName || '').trim().slice(0, 80)

      return await Room.create({
        code: candidateCode,
        name: trimmedRoomName || `${user.name}'s Room`,
        maxMembers: limit,
        creator: user._id,
        members: [{ user: user._id, role: 'creator', status: 'online' }],
        tasks: [],
        messages: [],
      })
    } catch (error) {
      if (!isDuplicateRoomCodeError(error)) throw error
      candidateCode = ''
    }
  }

  throw new Error('Unable to generate a unique room code.')
}

// ✅ Everything is now wrapped in a factory that receives `io`
export function createRoomController(io) {
  const createRoom = async (req, res) => {
    try {
      console.log('[Room] createRoom called, req.user:', req.user?._id)
      const { roomName, maxMembers } = req.body
      console.log('[Room] Resolving user...')
      const roomUser = await resolveRoomUser(req)
      console.log('[Room] User resolved:', roomUser?._id)

      if (!roomUser) {
        return res.status(401).json({ message: 'Authentication required.' })
      }

      console.log('[Room] Creating room document...')
      const room = await createRoomDocument({ roomName, maxMembers, user: roomUser })
      console.log('[Room] Room created:', room.code)

      return fetchRoomBundle(room.code, roomUser, res, io)
    } catch (error) {
      console.error('[Room] createRoom error:', error)

      if (error.statusCode === 400) {
        return res.status(400).json({ message: error.message })
      }

      const message = process.env.NODE_ENV === 'production'
        ? 'Unable to create room. Please try again.'
        : 'Server Error: ' + error.message
      res.status(500).json({ message })
    }
  }

  const joinRoom = async (req, res) => {
    try {
      const { roomCode } = req.body
      const normalizedRoomCode = normalizeRoomCode(roomCode)
      const roomUser = await resolveRoomUser(req)

      if (!normalizedRoomCode) {
        return res.status(400).json({ message: 'Room code is required.' })
      }

      if (!roomUser) {
        return res.status(401).json({ message: 'Authentication required.' })
      }

      const userId = toId(roomUser._id)
      const existingMember = await Room.updateOne(
        { code: normalizedRoomCode, 'members.user': userId },
        { $set: { 'members.$.status': 'online' } },
      )

      if (!existingMember.matchedCount) {
        const addedMember = await Room.updateOne(
          {
            code: normalizedRoomCode,
            'members.user': { $ne: userId },
            $expr: { $lt: [{ $size: { $ifNull: ['$members', []] } }, '$maxMembers'] },
          },
          {
            $push: {
              members: { user: roomUser._id, role: 'member', status: 'online' },
            },
          },
        )

        if (!addedMember.matchedCount) {
          const room = await Room.findOne({ code: normalizedRoomCode })
            .select('maxMembers members.user')
            .lean()

          if (!room) {
            return res.status(404).json({ message: 'Room not found.' })
          }

          const joinedConcurrently = (room.members || []).some((member) => toId(member.user) === userId)
          if (joinedConcurrently) {
            await Room.updateOne(
              { code: normalizedRoomCode, 'members.user': userId },
              { $set: { 'members.$.status': 'online' } },
            )
          } else {
            return res.status(400).json({
              message: `Room is full. Maximum capacity of ${room.maxMembers} reached.`,
            })
          }
        }
      }

      // NOTE: member-joined broadcast is handled by the socket.js 'join-room'
      // handler, which fires AFTER the client socket has actually joined the
      // Socket.io room. Broadcasting here would go nowhere because no socket
      // has called socket.join(roomCode) yet at this point in the flow.

      return fetchRoomBundle(normalizedRoomCode, roomUser, res, io)
    } catch (error) {
      console.error('[Room] joinRoom error:', error)
      const message = process.env.NODE_ENV === 'production'
        ? 'Unable to join room. Please try again.'
        : 'Server Error: ' + error.message;
      res.status(500).json({ message })
    }
  }

  const getRoomTasks = async (req, res) => {
    try {
      const roomCode = normalizeRoomCode(req.query.roomCode)
      if (!roomCode) return res.status(400).json({ message: 'Room code is required.' })

      const room = await Room.findOne({ code: roomCode })
        .select('tasks')
        .populate('tasks.assignedTo tasks.completedBy', 'name')
        .lean()
      if (!room) return res.status(404).json({ message: 'Room not found.' })

      const tasks = room.tasks.map((task) => ({
        id: task._id,
        title: task.title,
        assignedToId: task.assignedTo?._id,
        assignedToName: task.assignedTo?.name,
        completed: task.completed,
        completedBy: task.completedBy?.name,
        updatedAt: task.updatedAt,
      }))

      res.status(200).json(tasks)
    } catch (error) {
      res.status(500).json({ message: 'Server Error: ' + error.message })
    }
  }

  const getRoomMembers = async (req, res) => {
    try {
      const roomCode = normalizeRoomCode(req.query.roomCode)
      if (!roomCode) return res.status(400).json({ message: 'Room code is required.' })

      const room = await Room.findOne({ code: roomCode })
        .select('members')
        .populate('members.user', 'name email avatar')
        .lean()
      if (!room) return res.status(404).json({ message: 'Room not found.' })

      const members = room.members
        .filter((member) => member.user)
        .map((member) => ({
          id: member.user._id,
          name: member.user.name,
          email: member.user.email,
          avatar: member.user.avatar,
          role: member.role,
          status: member.status,
        }))

      res.status(200).json(members)
    } catch (error) {
      res.status(500).json({ message: 'Server Error: ' + error.message })
    }
  }

  return { createRoom, joinRoom, getRoomTasks, getRoomMembers }
}

const fetchRoomBundle = async (roomCode, user, res, io) => {
  const normalizedRoomCode = normalizeRoomCode(roomCode)
  const room = await Room.findOne({ code: normalizedRoomCode })
    .select('code name maxMembers creator members tasks messages sharedTimer timerSettings createdAt')
    .populate('creator', 'name')
    .populate('members.user', 'name email avatar')
    .populate('tasks.assignedTo', 'name')
    .populate('tasks.completedBy', 'name')
    .populate('messages.user', 'name avatar')
    .lean()

  if (!room) {
    console.error(`[Room] Room not found: ${normalizedRoomCode}`)
    return res.status(404).json({ message: 'Room not found.' })
  }

  const roomData = room
  
  console.log(`[Room] Fetching bundle for ${normalizedRoomCode}:`, {
    roomCode: roomData.code,
    roomName: roomData.name,
    creatorId: roomData.creator?._id,
    creatorName: roomData.creator?.name,
    membersCount: roomData.members?.length || 0,
    tasksCount: roomData.tasks?.length || 0,
  })

  // Return all room data without filtering by connected users
  // Users should see the complete state of their room, not just currently online members
  const bundle = serializeRoomBundle(roomData, user)
  console.log(`[Room] Serialized bundle:`, {
    roomCode: bundle.room.code,
    creatorId: bundle.room.creatorId,
    creatorName: bundle.room.creatorName,
    membersCount: bundle.members.length,
    tasksCount: bundle.tasks.length,
  })
  
  return res.status(200).json(bundle)
}