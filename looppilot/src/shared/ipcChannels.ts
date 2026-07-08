// §6 IPC channels (normative)

export const IPC = {
  // settings
  SETTINGS_GET: 'settings:get',
  SETTINGS_SET: 'settings:set',
  // preflight
  PREFLIGHT_CHECK: 'preflight:check',
  // chat / spec
  CHAT_SEND: 'chat:send',
  CHAT_DELTA: 'chat:delta',
  CHAT_DONE: 'chat:done',
  CHAT_RESET: 'chat:reset',
  SPEC_UPDATED: 'spec:updated',
  SPEC_CONFIRM: 'spec:confirm',
  // mapping
  MAPPING_START: 'mapping:start',
  MAPPING_CANCEL: 'mapping:cancel',
  MAPPING_STEP: 'mapping:step',
  MAPPING_DONE: 'mapping:done',
  // automation (DevBench)
  AUTOMATION_TEST: 'automation:test',
  // run engine
  RUN_START: 'run:start',
  RUN_PAUSE: 'run:pause',
  RUN_RESUME: 'run:resume',
  RUN_STOP: 'run:stop',
  RUN_APPROVE: 'run:approve',
  RUN_EVENT: 'run:event',
  // loop library
  LOOPS_LIST: 'loops:list',
  LOOPS_SAVE: 'loops:save',
  LOOPS_LOAD: 'loops:load',
  LOOPS_DELETE: 'loops:delete'
} as const

export type IpcChannel = (typeof IPC)[keyof typeof IPC]
