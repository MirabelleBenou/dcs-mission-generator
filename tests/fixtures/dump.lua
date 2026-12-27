-- Reads a file of Lua data as DCS does, in an empty environment, and prints one line for each value: path, type, value.
-- lua dump.lua <file> <name of the table>
local file, name = arg[1], arg[2]
local handle = assert(io.open(file, 'rb'))
local text = handle:read('*a')
handle:close()
local env = {}
local chunk = setfenv and assert(loadstring(text, name)) or assert(load(text, name, 't', env))
if setfenv then setfenv(chunk, env) end
chunk()

local function escaped(value)
  return (tostring(value):gsub('[%c\\]', function(c) return string.format('\\%03d', c:byte()) end))
end

local function dump(value, path)
  if type(value) == 'table' then
    io.write(path, '\ttable\t\n')
    for key, inner in pairs(value) do dump(inner, path .. '/' .. (type(key) == 'number' and '#' or '') .. escaped(key):gsub('^(%-?%d+)%.0$', '%1')) end
  else
    io.write(path, '\t', type(value), '\t', type(value) == 'number' and string.format('%.17g', value) or escaped(value), '\n')
  end
end
dump(env[name], '')
