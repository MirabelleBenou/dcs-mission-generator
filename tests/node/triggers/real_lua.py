"""Runs the triggers of a mission in a real Lua 5.1, second by second, as DCS is said to: the texts of `trig` become functions, and those
of `func` run every second. The world is a small one: time, flags, what is destroyed, who is in a zone. A text that calls anything that is
not in the catalogue fails. Reads JSON on its standard input, writes JSON on its standard output; `{"missing": true}` when there is no
such Lua. It also reads a table, or says whether a script loads.
With `tracks`, who is in a zone is worked out from where everybody is: a group follows its points, unless it is told to stop; one that waits
for a trigger is nowhere; a zone that is linked to a unit goes with it. The smoke is then logged with the place where it falls.
With `seats`, each aircraft has its own story: where it is from a second on, `{at, zone, down}`, `zone` being one or a list; a place
without a story is an empty seat, in no zone, whose height and speed are those of something that stands on the ground, and that DCS counts
as destroyed. A group that was told to vanish counts as destroyed too."""
import json
import sys

try:
    import lupa.lua51 as lupa
except ImportError:
    print('{"missing": true}')
    sys.exit(0)

WORLD = r"""
local names, dead, inside, landed, tracks, seats = ...
local log, flags, raised, gone, now = {}, {}, {}, {}, 0
local env = { mission = mission }

local function has(set, id) return set[tostring(id)] == true end
local function flag(name) return flags[name] or 0 end
local function raise(name, value) if value ~= 0 and flag(name) == 0 then raised[name] = now end flags[name] = value end

-- where everybody is
local groups, owners = {}, {}
for _, track in ipairs(tracks or {}) do
  groups[track.group], track.clock = track, 0
  for _, unit in ipairs(track.units) do owners[unit.id] = { track = track, unit = unit } end
end
local function middle(track)
  local points = track.points
  local last = points[1]
  for _, point in ipairs(points) do
    if point.t >= track.clock then
      local share = point.t > last.t and (track.clock - last.t) / (point.t - last.t) or 0
      return last.x + share * (point.x - last.x), last.y + share * (point.y - last.y)
    end
    last = point
  end
  return last.x, last.y
end
local function place(id)
  local x, y = middle(owners[id].track)
  return x + owners[id].unit.dx, y + owners[id].unit.dy
end
local function zone(id)
  for _, z in pairs(mission.triggers.zones) do
    if z.zoneId == id then
      if not z.linkUnit then return z.x, z.y, z.radius end
      local x, y = place(z.linkUnit)
      return x + z.x, y + z.y, z.radius
    end
  end
  error('no zone ' .. tostring(id))
end
local function near(id, zoneId)
  if owners[id].track.late then return false end
  local x, y = place(id)
  local zx, zy, radius = zone(zoneId)
  return (x - zx) ^ 2 + (y - zy) ^ 2 <= radius ^ 2
end
local function anyNear(zoneId, isWanted)
  for id, owner in pairs(owners) do if isWanted(owner.track) and near(id, zoneId) then return true end end
  return false
end
-- a group that a trigger brings in sets off from its first point then
local function drive()
  for _, track in pairs(groups) do
    if not track.stopped and not track.late then track.clock = now - (track.behind or 0) end
  end
end
local function seat(u)
  local found = {}
  for _, one in ipairs(seats[tostring(u)] or {}) do if one.at <= now then found = one end end
  return found
end
local function isIn(at, z)
  if type(at) ~= 'table' then return at == z end
  for _, one in pairs(at) do if one == z then return true end end
  return false
end
local function isDown(u) if seats then return not seats[tostring(u)] or seat(u).down == true end return has(landed, u) end
local function tell(g, what, value) if groups[g] then groups[g][what] = value end end

local known = {
  c_time_after = function(s) return now > s end,
  c_time_before = function(s) return now < s end,
  c_time_since_flag = function(f, s) return flag(f) ~= 0 and now >= raised[f] + s end,
  c_flag_equals = function(f, v) return flag(f) == v end,
  c_flag_less = function(f, v) return flag(f) < v end,
  c_flag_more = function(f, v) return flag(f) > v end,
  c_flag_is_false = function(f) return flag(f) == 0 end,
  c_flag_is_true = function(f) return flag(f) ~= 0 end,
  c_group_dead = function(g) return gone[g] == true or has(dead, 'group ' .. g) end,
  c_unit_dead = function(u) return (seats and not seats[tostring(u)]) or has(dead, 'unit ' .. u) end,
  c_dead_zone = function(z) return has(dead, 'zone ' .. z) end,
  c_group_life_less = function(g) return has(dead, 'half ' .. g) end,
  c_part_of_coalition_in_zone = function(side, z, kind)
    if not tracks then return has(inside, side .. ' ' .. kind) end
    return anyNear(z, function(track) return track.side == side and track.kind == kind end)
  end,
  c_part_of_group_in_zone = function(g, z)
    if not tracks then return has(inside, 'group ' .. g) end
    return anyNear(z, function(track) return track.group == g end)
  end,
  c_all_of_group_in_zone = function(g, z)
    if not tracks then return has(inside, 'all ' .. g) end
    if gone[g] or not groups[g] then return false end
    for id, owner in pairs(owners) do if owner.track.group == g and not near(id, z) then return false end end
    return true
  end,
  c_unit_in_zone = function(u, z)
    if seats then return isIn(seat(u).zone, z) end
    if tracks then return near(u, z) end
    return has(landed, u)
  end,
  c_unit_altitude_lower_AGL = isDown,
  c_unit_speed_lower = isDown,
  c_cargo_unhooked_in_zone = function(cargo, z) return has(landed, cargo) end,
  a_set_flag = function(f) raise(f, 1) end,
  a_clear_flag = function(f) raise(f, 0) end,
  a_set_flag_value = function(f, v) raise(f, v) end,
  a_inc_flag = function(f, v) raise(f, flag(f) + v) end,
  a_set_flag_random = function(f, low, high) raise(f, DRAWN) end,
  a_activate_group = function(g)
    if groups[g] and groups[g].late then tell(g, 'behind', now - groups[g].points[1].t) end
    tell(g, 'late', false)
  end,
  a_deactivate_group = function(g) gone[g] = true end,
  a_group_stop = function(g) tell(g, 'stopped', true) end,
  a_group_resume = function(g) tell(g, 'stopped', false) end,
  a_explosion_marker = function(z) if tracks then log[#log][3], log[#log][4] = zone(z) end end,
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
  drive()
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
        WORLD, table(lua, job['predicates']), sets['dead'], sets['inside'], sets['landed'],
        lua.table_from(job['tracks'], recursive=True) if 'tracks' in job else None,
        lua.table_from(job['seats'], recursive=True) if 'seats' in job else None)
    for time in range(job.get('until', 10) + 1):
        for event in job.get('events', []):
            if event['at'] == time:
                for name, items in event.items():
                    if name == 'flags':
                        for flag, value in items.items():
                            raise_flag(flag, value)
                    elif name == 'back':
                        for item in items:
                            sets['dead'][str(item)] = None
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
