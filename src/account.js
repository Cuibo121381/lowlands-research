import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()

let client = null
if (url && key) {
  try {
    client = createClient(url, key, { auth: { flowType: 'pkce' } })
  } catch {
    // An incomplete deployment must still serve the public catalogue.
  }
}
export const configured = Boolean(client)

function accountClient() {
  if (!client) throw new Error('网站尚未连接账户服务，岗位搜索仍可使用。')
  return client
}

async function signedInUser() {
  const { data, error } = await accountClient().auth.getSession()
  if (error) throw error
  if (!data.session) throw new Error('请先登录，再查看或更新申请记录。')
  return data.session.user.id
}

export function watchSession(callback) {
  if (!client) {
    callback(null)
    return () => {}
  }
  let active = true
  const { data } = client.auth.onAuthStateChange((_event, session) => {
    // Let the SDK release its auth lock before subscribers start database requests.
    setTimeout(() => { if (active) callback(session) }, 0)
  })
  return () => {
    active = false
    data.subscription.unsubscribe()
  }
}

export async function signIn() {
  const { error } = await accountClient().auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: new URL(import.meta.env.BASE_URL, window.location.origin).href },
  })
  if (error) throw error
}

export async function signOut() {
  const { error } = await accountClient().auth.signOut({ scope: 'local' })
  if (error) throw error
}

export async function loadProgress() {
  const userId = await signedInUser()
  const records = []
  let cursor = ''
  for (;;) {
    const { data, error } = await client.from('application_progress')
      .select('job_id,saved,status,job_snapshot')
      .eq('user_id', userId).gt('job_id', cursor)
      .order('job_id').limit(200)
    if (error) throw error
    records.push(...data)
    if (data.length < 200) return records
    cursor = data[data.length - 1].job_id
  }
}

export async function saveProgress(job, { saved, status }) {
  const userId = await signedInUser()
  const table = client.from('application_progress')
  const { error } = !saved && status === 'none'
    ? await table.delete().eq('user_id', userId).eq('job_id', job.id)
    : await table.upsert({
        user_id: userId,
        job_id: job.id,
        saved,
        status,
        job_snapshot: job,
      }, { onConflict: 'user_id,job_id' })
  if (error) throw error
}
