import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { isOwnerBwUser, resolveBwRole } from '../../shared/bw-staff-access'
import {
  ACADEMY_MODULES,
  CALL_SCRIPTS,
  CLIENT_SCENARIOS,
  CAPSTONE_EXAM_QUESTIONS,
  CORPORATE_WORKBOOK_SHEETS,
  ENCYCLOPEDIA_ARTICLES,
  FREE_CERTIFIED_COURSES,
  HOW_TO_GUIDES,
  INTERACTIVE_DEAL_LABS,
  JARGONS_DICTIONARY,
  MORTGAGE_ACADEMY_LIBRARY,
  MORTGAGE_FORMULAS,
  OBJECTION_SIMULATOR_SCENARIOS,
  ROLE_CERTIFICATION_ROADMAPS,
  SALES_CLASS_LESSONS,
  STAFF_ROLE_CHECKLISTS,
} from '../../shared/academy'
import { bad, forbidden, nowIso } from '../util'
import { body } from './helpers'

export const academyRoutes: FastifyPluginAsync = async app => {
  app.get('/api/academy', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Betterway Academy is for internal staff')
    const progress = q.all(
      `SELECT course_id, lesson_id, quiz_score, completed_at FROM academy_progress WHERE user_id = ?`,
      user.id,
    )
    return {
      ok: true,
      courses: ACADEMY_MODULES,
      salesLessons: SALES_CLASS_LESSONS,
      encyclopedia: ENCYCLOPEDIA_ARTICLES,
      jargons: JARGONS_DICTIONARY,
      formulas: MORTGAGE_FORMULAS,
      roleChecklists: STAFF_ROLE_CHECKLISTS,
      objectionScenarios: OBJECTION_SIMULATOR_SCENARIOS,
      dealLabs: INTERACTIVE_DEAL_LABS,
      clientScenarios: CLIENT_SCENARIOS,
      callScripts: CALL_SCRIPTS,
      howToGuides: HOW_TO_GUIDES,
      certifiedCourses: FREE_CERTIFIED_COURSES,
      roadmaps: ROLE_CERTIFICATION_ROADMAPS,
      workbookSheets: CORPORATE_WORKBOOK_SHEETS,
      capstoneCount: CAPSTONE_EXAM_QUESTIONS.length,
      progress,
    }
  })

  app.get('/api/academy/library', async req => {
    if (req.user?.party_id) throw forbidden('Staff only')
    return { ok: true, library: MORTGAGE_ACADEMY_LIBRARY }
  })

  app.get('/api/academy/progress', async req => {
    const user = req.user!
    const role = resolveBwRole(user)
    const isLeadership = isOwnerBwUser(user) || role === 'TEAM_MANAGER' || role === 'OPERATIONS_MANAGER' || role === 'HR_MANAGER'
    const mine = q.all(`SELECT * FROM academy_progress WHERE user_id = ? ORDER BY completed_at DESC`, user.id)
    const team = isLeadership
      ? q.all(
          `SELECT u.id AS user_id, u.name, COUNT(ap.id) AS completed_lessons, AVG(ap.quiz_score) AS avg_score
           FROM users u LEFT JOIN academy_progress ap ON ap.user_id = u.id
           WHERE u.deleted_at IS NULL AND u.active = 1
           GROUP BY u.id, u.name ORDER BY completed_lessons DESC`,
        )
      : []
    return { ok: true, progress: mine, team }
  })

  app.post('/api/academy/progress', async req => {
    const user = req.user!
    const b = body<{ course_id?: string; lesson_id?: string; quiz_score?: number }>(req)
    const courseId = String(b.course_id || 'core-mortgage').trim()
    const lessonId = String(b.lesson_id || '').trim()
    if (!lessonId) throw bad('lesson_id is required')
    const now = nowIso()
    q.run(
      `INSERT INTO academy_progress(user_id, course_id, lesson_id, quiz_score, completed_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, lesson_id) DO UPDATE SET
         quiz_score = COALESCE(excluded.quiz_score, academy_progress.quiz_score),
         completed_at = excluded.completed_at`,
      user.id,
      courseId,
      lessonId,
      b.quiz_score !== undefined ? Number(b.quiz_score) : null,
      now,
    )
    return { ok: true, courseId, lessonId, completedAt: now }
  })

  app.post('/api/academy/quiz', async req => {
    const user = req.user!
    const b = body<{ moduleId?: string; answers?: Record<string, number> }>(req)
    const mod = ACADEMY_MODULES.find(m => m.id === b.moduleId)
    const questions = mod ? mod.quiz : CAPSTONE_EXAM_QUESTIONS
    const answers = b.answers ?? {}
    let correct = 0
    for (const qItem of questions) {
      if (answers[qItem.id] === qItem.correctIndex) correct += 1
    }
    const scorePct = questions.length > 0 ? Math.round((correct / questions.length) * 100) : 0
    const lessonId = mod ? `quiz:${mod.id}` : 'quiz:capstone'
    q.run(
      `INSERT INTO academy_progress(user_id, course_id, lesson_id, quiz_score, completed_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, lesson_id) DO UPDATE SET quiz_score = excluded.quiz_score, completed_at = excluded.completed_at`,
      user.id,
      mod ? mod.id : 'capstone',
      lessonId,
      scorePct,
      nowIso(),
    )
    return { ok: true, correct, total: questions.length, scorePct, passed: scorePct >= 80 }
  })
}
