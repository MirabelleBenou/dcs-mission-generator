"""Runs the triggers of a mission in a real Lua 5.1, second by second, as DCS is said to: the texts of `trig` become functions, and those
of `func` run every second. The world is a small one: time, flags, what is destroyed, who is in a zone. A text that calls anything that is
not in the catalogue fails. Reads JSON on its standard input, writes JSON on its standard output; `{"missing": true}` when there is no
such Lua. It also reads a table, or says whether a script loads."""
import json
import sys

try:
    import lupa.lua51 as lupa
except ImportError:
    print('{"missing": true}')
    sys.exit(0)

WORLD = r"""
local names, dead, inside, landed = ...
local log, flags, raised, now = {}, {}, {}, 0
local env = { mission = mission }

local function has(set, id) return set[tostring(id)] == true end
local function flag(name) return flags[name] or 0 end
local function raise(name, value) if value ~= 0 and flag(name) == 0 then raised[name] = now end flags[name] = value end

local known = {
  c_time_after = function(s) return now > s end,
  c_time_since_flag = function(f, s) return flag(f) ~= 0 and now >= raised[f] + s end,
  c_flag_equals = function(f, v) return flag(f) == v end,
  c_flag_less = function(f, v) return flag(f) < v end,
  c_flag_is_true = function(f) return flag(f) ~= 0 end,
  c_group_dead = function(g) return has(dead, 'group ' .. g) end,
  c_unit_dead = function(u) return has(dead, 'unit ' .. u) end,
  c_dead_zone = function(z) return has(dead, 'zone ' .. z) end,
  c_group_life_less = function(g) return has(dead, 'half ' .. g) end,
  c_part_of_coalition_in_zone = function(side, zone, kind) return has(inside, side .. ' ' .. kind) end,
  c_part_of_group_in_zone = function(g) return has(inside, 'group ' .. g) end,
  c_unit_in_zone = function(u) return has(landed, u) end,
  c_unit_altitude_lower_AGL = function(u) return has(landed, u) end,
  c_unit_speed_lower = function(u) return has(landed, u) end,
  a_set_flag = function(f) raise(f, 1) end,
  a_set_flag_value = function(f, v) raise(f, v) end,
  a_inc_flag = function(f, v) raise(f, flag(f) + v) end,
  a_set_flag_random = function(f, low, high) raise(f, DRAWN) end,
}
for name in pairs(names) do
  env[name] = function(...)
    if name:sub(1, 2) == 'a_' then log[#log + 1] = { now, name, ... } end
    local act = known[name]
    if act then return act(...) end
    return false
  end
end
env.getValueDictByKey = function(key) return assert(dictionary[key], 'no text ' .. tostring(key)) end
env.getValueResourceByKey = function(key) return assert(mapResource[key], 'no file ' .. tostring(key)) end
setmetatable(env, { __index = function(_, name) error('calls ' .. tostring(name)) end })

local function made(text) local f = assert(loadstring(text)); return setfenv(f, env) end
for _, list in ipairs({ 'conditions', 'actions' }) do
  for i, text in pairs(mission.trig[list]) do mission.trig[list][i] = made(text) end
end
local function run(list)
  local order = {}
  for i in pairs(list) do order[#order + 1] = i end
  table.sort(order)
  for _, i in ipairs(order) do if list[i] then made(list[i])() end end
end
local function step(time)
  now = time
  if time == 0 then run(mission.trig.funcStartup) end
  run(mission.trig.func)
end
return step, function(f, v) raise(f, v) end, log
"""


def table(lua, items):
    return lua.table_from({str(item): True for item in items})


def play(job):
    lua = lupa.LuaRuntime(encoding='utf-8', unpack_returned_tuples=True)
    for name in ('mission', 'dictionary', 'mapResource'):
        lua.execute(job[name])
    lua.globals().DRAWN = job.get('drawn', 50)
    sets = {name: table(lua, []) for name in ('dead', 'inside', 'landed')}
    step, raise_flag, log = lua.eval('function(text, ...) return assert(loadstring(text))(...) end')(
        WORLD, table(lua, job['predicates']), sets['dead'], sets['inside'], sets['landed'])
    for time in range(job.get('until', 10) + 1):
        for event in job.get('events', []):
            if event['at'] == time:
                for name, items in event.items():
                    if name == 'flags':
                        for flag, value in items.items():
                            raise_flag(flag, value)
                    elif name != 'at':
                        for item in items:
                            sets[name][str(item)] = True
        step(time)
    return [[value for _, value in sorted(entry.items())] for entry in log.values()]


def read(job):
    """The table that Lua finds at a path of a document, as an object whose keys are texts."""
    lua = lupa.LuaRuntime(encoding='utf-8')
    lua.execute(job['read'])
    value = lua.globals()
    for key in job['path']:
        value = value[key]
    plain = lambda v: {str(k): plain(inner) for k, inner in v.items()} if lupa.lua_type(v) == 'table' else v
    return plain(value)


def main():
    out = []
    for job in json.load(sys.stdin):
        if 'read' in job:
            out.append(read(job))
        elif 'script' in job:
            lua = lupa.LuaRuntime(encoding='latin-1')
            out.append(lua.eval("function(t) return loadstring(t, '=x') ~= nil end")(job['script']))
        else:
            out.append(play(job))
    print(json.dumps(out))


main()
