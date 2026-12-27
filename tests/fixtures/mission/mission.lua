mission = 
{
	["groundControl"] = 
	{
		["passwords"] = 
		{
			["artillery_commander"] = {},
			["instructor"] = {},
			["observer"] = {},
			["forward_observer"] = {},
		}, -- end of ["passwords"]
		["isPilotControlVehicles"] = false,
	}, -- end of ["groundControl"]
	["requiredModules"] = {}, -- [[ kept as it is ]] --
	--[==[ a long comment ]] of ours
	]==]
	["date"] = 
	{
		["Day"] = 14,
		["Year"] = 1986,
		["Month"] = 5,
	}, -- end of ["date"]
	["trig"] = 
	{
		["actions"] = 
		{
			[1] = "a_activate_group(5); mission.trig.func[1]=nil;",
		}, -- end of ["actions"]
		["events"] = {},
		["custom"] = {},
		["func"] = 
		{
			[1] = "if mission.trig.conditions[1]() then mission.trig.actions[1]() end",
		}, -- end of ["func"]
		["flag"] = 
		{
			[1] = true,
		}, -- end of ["flag"]
		["conditions"] = 
		{
			[1] = "return(c_group_dead(4) )",
		}, -- end of ["conditions"]
		["customStartup"] = {},
		["funcStartup"] = {},
	}, -- end of ["trig"]
	["maxDictId"] = 9,
	["result"] = 
	{
		["offline"] = 
		{
			["conditions"] = {},
			["actions"] = {},
			["func"] = {},
		}, -- end of ["offline"]
		["total"] = 0,
	}, -- end of ["result"]
	["pictureFileNameN"] = {},
	["descriptionNeutralsTask"] = "DictKey_descriptionNeutralsTask_4",
	["weather"] = 
	{
		["atmosphere_type"] = 0,
		["wind"] = 
		{
			["at8000"] = 
			{
				["speed"] = 0,
				["dir"] = 0,
			}, -- end of ["at8000"]
			["atGround"] = 
			{
				["speed"] = 3,
				["dir"] = 90,
			}, -- end of ["atGround"]
			["at2000"] = 
			{
				["speed"] = 6,
				["dir"] = 100,
			}, -- end of ["at2000"]
		}, -- end of ["wind"]
		["visibility"] = 
		{
			["distance"] = 80000,
		}, -- end of ["visibility"]
		["halo"] = 
		{
			["preset"] = "auto",
		}, -- end of ["halo"]
		["season"] = 
		{
			["temperature"] = 20,
		}, -- end of ["season"]
		["type_weather"] = 0,
		["qnh"] = 760,
		["cyclones"] = {},
		["name"] = "Winter, clean sky",
		["fog"] = 
		{
			["thickness"] = 0,
			["visibility"] = 0,
		}, -- end of ["fog"]
		["dust_density"] = 0,
		["modifiedTime"] = false,
		["enable_fog"] = false,
		["groundTurbulence"] = 0,
		["enable_dust"] = false,
		["clouds"] = 
		{
			["thickness"] = 200,
			["density"] = 0,
			["preset"] = "Preset2",
			["base"] = 2500,
			["iprecptns"] = 0,
		}, -- end of ["clouds"]
	}, -- end of ["weather"]
	["theatre"] = "Syria",
	["triggers"] = 
	{
		["zones"] = 
		{
			[1] = 
			{
				["radius"] = 3000,
				["zoneId"] = 1,
				["color"] = 
				{
					[1] = 1,
					[2] = 1,
					[3] = 1,
					[4] = 0.15,
				}, -- end of ["color"]
				["properties"] = {},
				["hidden"] = false,
				["y"] = 60000,
				["x"] = -20000,
				["name"] = "Objective",
				["heading"] = 0,
				["type"] = 0,
			}, -- end of [1]
			[2] = 
			{
				["radius"] = 30,
				["zoneId"] = 2,
				["color"] = 
				{
					[1] = 1,
					[2] = 1,
					[3] = 1,
					[4] = 0.15,
				}, -- end of ["color"]
				["properties"] = {},
				["hidden"] = false,
				["y"] = 55000,
				["x"] = -15000,
				["name"] = "Bridge",
				["heading"] = 0,
				["type"] = 2,
				["verticies"] = 
				{
					[1] = 
					{
						["y"] = 54990,
						["x"] = -15050,
					}, -- end of [1]
					[2] = 
					{
						["y"] = 55010,
						["x"] = -15050,
					}, -- end of [2]
					[3] = 
					{
						["y"] = 55010,
						["x"] = -14950,
					}, -- end of [3]
					[4] = 
					{
						["y"] = 54990,
						["x"] = -14950,
					}, -- end of [4]
				}, -- end of ["verticies"]
			}, -- end of [2]
			[3] = 
			{
				["radius"] = 900,
				["zoneId"] = 3,
				["color"] = 
				{
					[1] = 1,
					[2] = 1,
					[3] = 1,
					[4] = 0.15,
				}, -- end of ["color"]
				["properties"] = {},
				["hidden"] = false,
				["y"] = 10,
				["x"] = 5,
				["name"] = "Escort",
				["heading"] = 0,
				["type"] = 0,
				["linkUnit"] = 101,
			}, -- end of [3]
			[4] = 
			{
				["radius"] = 100,
				["zoneId"] = 4,
				["color"] = 
				{
					[1] = 1,
					[2] = 1,
					[3] = 1,
					[4] = 0.15,
				}, -- end of ["color"]
				["properties"] = {},
				["hidden"] = false,
				["y"] = 1000,
				["x"] = 1000,
				["name"] = "Same",
				["heading"] = 0,
				["type"] = 0,
			}, -- end of [4]
			[5] = 
			{
				["radius"] = 100,
				["zoneId"] = 5,
				["color"] = 
				{
					[1] = 1,
					[2] = 1,
					[3] = 1,
					[4] = 0.15,
				}, -- end of ["color"]
				["properties"] = {},
				["hidden"] = false,
				["y"] = 1000,
				["x"] = 2000,
				["name"] = "Same",
				["heading"] = 0,
				["type"] = 0,
			}, -- end of [5]
		}, -- end of ["zones"]
	}, -- end of ["triggers"]
	["map"] = 
	{
		["centerY"] = 0,
		["zoom"] = 1000000,
		["centerX"] = 0,
	}, -- end of ["map"]
	["coalitions"] = 
	{
		["neutrals"] = 
		{
			[1] = 7,
			[2] = 18,
		}, -- end of ["neutrals"]
		["blue"] = 
		{
			[1] = 2,
			[2] = 4,
			[3] = 5,
			[4] = 80,
		}, -- end of ["blue"]
		["red"] = 
		{
			[1] = 68,
			[2] = 47,
			[3] = 81,
		}, -- end of ["red"]
	}, -- end of ["coalitions"]
	["descriptionText"] = "DictKey_descriptionText_1",
	["pictureFileNameR"] = {},
	["descriptionBlueTask"] = "DictKey_descriptionBlueTask_3",
	["goals"] = {},
	["descriptionRedTask"] = "DictKey_descriptionRedTask_2",
	["pictureFileNameB"] = {},
	["coalition"] = 
	{
		["neutrals"] = 
		{
			["bullseye"] = 
			{
				["y"] = 0,
				["x"] = 0,
			}, -- end of ["bullseye"]
			["nav_points"] = {},
			["name"] = "neutrals",
			["country"] = {},
		}, -- end of ["neutrals"]
		["blue"] = 
		{
			["bullseye"] = 
			{
				["y"] = -268000,
				["x"] = -35000,
			}, -- end of ["bullseye"]
			["nav_points"] = {},
			["name"] = "blue",
			["country"] = 
			{
				[1] = 
				{
					["id"] = 2,
					["name"] = "USA",
					["plane"] = 
					{
						["group"] = 
						{
							[1] = 
							{
								["modulation"] = 0,
								["tasks"] = {},
								["radioSet"] = false,
								["task"] = "CAP",
								["uncontrolled"] = false,
								["route"] = 
								{
									["points"] = 
									{
										[1] = 
										{
											["alt"] = 0,
											["type"] = "TakeOffParking",
											["ETA"] = 0,
											["alt_type"] = "BARO",
											["formation_template"] = "",
											["y"] = -33253.5,
											["x"] = 221469.5,
											["ETA_locked"] = true,
											["speed"] = 0,
											["action"] = "From Parking Area",
											["task"] = 
											{
												["id"] = "ComboTask",
												["params"] = 
												{
													["tasks"] = {},
												}, -- end of ["params"]
											}, -- end of ["task"]
											["speed_locked"] = true,
											["airdromeId"] = 16,
										}, -- end of [1]
										[2] = 
										{
											["alt"] = 6000,
											["type"] = "Turning Point",
											["ETA"] = 196.6,
											["alt_type"] = "BARO",
											["formation_template"] = "",
											["y"] = 10000,
											["x"] = 221469.5,
											["ETA_locked"] = false,
											["speed"] = 220,
											["action"] = "Turning Point",
											["task"] = 
											{
												["id"] = "ComboTask",
												["params"] = 
												{
													["tasks"] = {},
												}, -- end of ["params"]
											}, -- end of ["task"]
											["speed_locked"] = true,
										}, -- end of [2]
										[3] = 
										{
											["alt"] = 0,
											["type"] = "Land",
											["ETA"] = 522.7,
											["alt_type"] = "BARO",
											["formation_template"] = "",
											["y"] = -35000,
											["x"] = 221000,
											["ETA_locked"] = false,
											["speed"] = 138,
											["action"] = "Landing",
											["task"] = 
											{
												["id"] = "ComboTask",
												["params"] = 
												{
													["tasks"] = {},
												}, -- end of ["params"]
											}, -- end of ["task"]
											["speed_locked"] = true,
											["airdromeId"] = 16,
										}, -- end of [3]
									}, -- end of ["points"]
								}, -- end of ["route"]
								["groupId"] = 11,
								["hidden"] = false,
								["units"] = 
								{
									[1] = 
									{
										["alt"] = 0,
										["alt_type"] = "BARO",
										["livery_id"] = "default",
										["skill"] = "Client",
										["speed"] = 0,
										["type"] = "F-16C_50",
										["unitId"] = 111,
										["psi"] = -1.5707963267948966,
										["onboard_num"] = "111",
										["x"] = 221469.5,
										["name"] = "Viper-1",
										["payload"] = 
										{
											["pylons"] = 
											{
												[1] = 
												{
													["CLSID"] = "{AIM-9M}",
												}, -- end of [1]
											}, -- end of ["pylons"]
											["fuel"] = 3249,
											["flare"] = 60,
											["ammo_type"] = 1,
											["chaff"] = 60,
											["gun"] = 100,
										}, -- end of ["payload"]
										["y"] = -33253.5,
										["heading"] = 1.5707963267948966,
										["callsign"] = 
										{
											[1] = 1,
											[2] = 1,
											[3] = 1,
											["name"] = "Enfield11",
										}, -- end of ["callsign"]
										["parking"] = "7",
										["parking_id"] = "10",
										["datalinks"] = 
										{
											["Link16"] = 
											{
												["network"] = 
												{
													["teamMembers"] = 
													{
														[1] = 
														{
															["missionUnitId"] = 111,
															["TDOA"] = true,
														}, -- end of [1]
														[2] = 
														{
															["missionUnitId"] = 112,
															["TDOA"] = true,
														}, -- end of [2]
													}, -- end of ["teamMembers"]
												}, -- end of ["network"]
											}, -- end of ["Link16"]
										}, -- end of ["datalinks"]
									}, -- end of [1]
									[2] = 
									{
										["alt"] = 0,
										["alt_type"] = "BARO",
										["livery_id"] = "default",
										["skill"] = "Client",
										["speed"] = 0,
										["type"] = "F-16C_50",
										["unitId"] = 112,
										["psi"] = -1.5707963267948966,
										["onboard_num"] = "112",
										["x"] = 221520.5,
										["name"] = "Viper-2",
										["payload"] = 
										{
											["pylons"] = 
											{
												[1] = 
												{
													["CLSID"] = "{AIM-9M}",
												}, -- end of [1]
											}, -- end of ["pylons"]
											["fuel"] = 3249,
											["flare"] = 60,
											["ammo_type"] = 1,
											["chaff"] = 60,
											["gun"] = 100,
										}, -- end of ["payload"]
										["y"] = -33260.5,
										["heading"] = 1.5707963267948966,
										["callsign"] = 
										{
											[1] = 1,
											[2] = 1,
											[3] = 2,
											["name"] = "Enfield12",
										}, -- end of ["callsign"]
										["parking"] = "8",
										["parking_id"] = "11",
									}, -- end of [2]
								}, -- end of ["units"]
								["y"] = -33253.5,
								["x"] = 221469.5,
								["name"] = "Viper",
								["communication"] = true,
								["start_time"] = 0,
								["frequency"] = 251,
							}, -- end of [1]
							[2] = 
							{
								["modulation"] = 0,
								["tasks"] = {},
								["radioSet"] = false,
								["task"] = "Refueling",
								["uncontrolled"] = false,
								["route"] = 
								{
									["points"] = 
									{
										[1] = 
										{
											["alt"] = 6000,
											["type"] = "Turning Point",
											["ETA"] = 0,
											["alt_type"] = "BARO",
											["formation_template"] = "",
											["y"] = -50000,
											["x"] = 100000,
											["ETA_locked"] = true,
											["speed"] = 200,
											["action"] = "Turning Point",
											["task"] = 
											{
												["id"] = "ComboTask",
												["params"] = 
												{
													["tasks"] = 
													{
														[1] = 
														{
															["number"] = 1,
															["auto"] = false,
															["enabled"] = true,
															["id"] = "Tanker",
															["params"] = {},
														}, -- end of [1]
														[2] = 
														{
															["number"] = 2,
															["auto"] = false,
															["enabled"] = true,
															["id"] = "WrappedAction",
															["params"] = 
															{
																["action"] = 
																{
																	["id"] = "EPLRS",
																	["params"] = 
																	{
																		["value"] = true,
																		["groupId"] = 4,
																	}, -- end of ["params"]
																}, -- end of ["action"]
															}, -- end of ["params"]
														}, -- end of [2]
													}, -- end of ["tasks"]
												}, -- end of ["params"]
											}, -- end of ["task"]
											["speed_locked"] = true,
										}, -- end of [1]
										[2] = 
										{
											["alt"] = 6000,
											["type"] = "Turning Point",
											["ETA"] = 250,
											["alt_type"] = "BARO",
											["formation_template"] = "",
											["y"] = -50000,
											["x"] = 150000,
											["ETA_locked"] = false,
											["speed"] = 200,
											["action"] = "Turning Point",
											["task"] = 
											{
												["id"] = "ComboTask",
												["params"] = 
												{
													["tasks"] = 
													{
														[1] = 
														{
															["number"] = 1,
															["auto"] = false,
															["enabled"] = true,
															["id"] = "Orbit",
															["params"] = 
															{
																["pattern"] = "Circle",
																["altitude"] = 6000,
																["speed"] = 200,
															}, -- end of ["params"]
														}, -- end of [1]
													}, -- end of ["tasks"]
												}, -- end of ["params"]
											}, -- end of ["task"]
											["speed_locked"] = true,
										}, -- end of [2]
									}, -- end of ["points"]
								}, -- end of ["route"]
								["groupId"] = 12,
								["hidden"] = false,
								["units"] = 
								{
									[1] = 
									{
										["alt"] = 6000,
										["alt_type"] = "BARO",
										["livery_id"] = "default",
										["skill"] = "High",
										["speed"] = 200,
										["type"] = "KC-135",
										["unitId"] = 121,
										["psi"] = 0,
										["onboard_num"] = "121",
										["x"] = 100000,
										["name"] = "Texaco-1",
										["payload"] = 
										{
											["pylons"] = 
											{
												[1] = 
												{
													["CLSID"] = "{AIM-9M}",
												}, -- end of [1]
											}, -- end of ["pylons"]
											["fuel"] = 3249,
											["flare"] = 60,
											["ammo_type"] = 1,
											["chaff"] = 60,
											["gun"] = 100,
										}, -- end of ["payload"]
										["y"] = -50000,
										["heading"] = 0,
										["callsign"] = 
										{
											[1] = 1,
											[2] = 1,
											[3] = 1,
											["name"] = "Texaco11",
										}, -- end of ["callsign"]
									}, -- end of [1]
								}, -- end of ["units"]
								["y"] = -50000,
								["x"] = 100000,
								["name"] = "Texaco",
								["communication"] = true,
								["start_time"] = 0,
								["frequency"] = 251,
								["lateActivation"] = false,
							}, -- end of [2]
							[3] = 
							{
								["modulation"] = 0,
								["tasks"] = {},
								["radioSet"] = false,
								["task"] = "CAS",
								["uncontrolled"] = false,
								["route"] = 
								{
									["points"] = 
									{
										[1] = 
										{
											["alt"] = 3000,
											["type"] = "Turning Point",
											["ETA"] = 0,
											["alt_type"] = "BARO",
											["formation_template"] = "",
											["y"] = 0,
											["x"] = 40000,
											["ETA_locked"] = true,
											["speed"] = 130,
											["action"] = "Turning Point",
											["task"] = 
											{
												["id"] = "ComboTask",
												["params"] = 
												{
													["tasks"] = 
													{
														[1] = 
														{
															["number"] = 1,
															["auto"] = false,
															["enabled"] = true,
															["id"] = "AttackGroup",
															["params"] = 
															{
																["groupId"] = 4,
																["weaponType"] = 1073741822,
															}, -- end of ["params"]
														}, -- end of [1]
														[2] = 
														{
															["number"] = 2,
															["auto"] = false,
															["enabled"] = true,
															["id"] = "AttackUnit",
															["params"] = 
															{
																["unitId"] = 51,
															}, -- end of ["params"]
														}, -- end of [2]
													}, -- end of ["tasks"]
												}, -- end of ["params"]
											}, -- end of ["task"]
											["speed_locked"] = true,
										}, -- end of [1]
										[2] = 
										{
											["alt"] = 3000,
											["type"] = "Turning Point",
											["ETA"] = 384.6,
											["alt_type"] = "BARO",
											["formation_template"] = "",
											["y"] = 30000,
											["x"] = 0,
											["ETA_locked"] = false,
											["speed"] = 130,
											["action"] = "Turning Point",
											["task"] = 
											{
												["id"] = "ComboTask",
												["params"] = 
												{
													["tasks"] = {},
												}, -- end of ["params"]
											}, -- end of ["task"]
											["speed_locked"] = true,
										}, -- end of [2]
									}, -- end of ["points"]
								}, -- end of ["route"]
								["groupId"] = 13,
								["hidden"] = false,
								["units"] = 
								{
									[1] = 
									{
										["alt"] = 3000,
										["alt_type"] = "BARO",
										["livery_id"] = "default",
										["skill"] = "Good",
										["speed"] = 130,
										["type"] = "A-10C_2",
										["unitId"] = 131,
										["psi"] = 0,
										["onboard_num"] = "131",
										["x"] = 40000,
										["name"] = "Strike-1",
										["payload"] = 
										{
											["pylons"] = 
											{
												[1] = 
												{
													["CLSID"] = "{AIM-9M}",
												}, -- end of [1]
											}, -- end of ["pylons"]
											["fuel"] = 3249,
											["flare"] = 60,
											["ammo_type"] = 1,
											["chaff"] = 60,
											["gun"] = 100,
										}, -- end of ["payload"]
										["y"] = 0,
										["heading"] = 0,
										["callsign"] = 
										{
											[1] = 2,
											[2] = 1,
											[3] = 1,
											["name"] = "Springfield11",
										}, -- end of ["callsign"]
									}, -- end of [1]
								}, -- end of ["units"]
								["y"] = 0,
								["x"] = 40000,
								["name"] = "Strike",
								["communication"] = true,
								["start_time"] = 0,
								["frequency"] = 251,
							}, -- end of [3]
						}, -- end of ["group"]
					}, -- end of ["plane"]
					["vehicle"] = 
					{
						["group"] = 
						{
							[1] = 
							{
								["visible"] = false,
								["tasks"] = {},
								["uncontrollable"] = false,
								["task"] = "Ground Nothing",
								["taskSelected"] = true,
								["route"] = 
								{
									["spans"] = {},
									["points"] = 
									{
										[1] = 
										{
											["alt"] = 0,
											["type"] = "Turning Point",
											["ETA"] = 0,
											["alt_type"] = "BARO",
											["formation_template"] = "",
											["y"] = -20000,
											["x"] = 30000,
											["ETA_locked"] = true,
											["speed"] = 0,
											["action"] = "Off Road",
											["task"] = 
											{
												["id"] = "ComboTask",
												["params"] = 
												{
													["tasks"] = {},
												}, -- end of ["params"]
											}, -- end of ["task"]
											["speed_locked"] = true,
										}, -- end of [1]
									}, -- end of ["points"]
								}, -- end of ["route"]
								["groupId"] = 7,
								["hidden"] = false,
								["units"] = 
								{
									[1] = 
									{
										["coldAtStart"] = false,
										["type"] = "Hawk ln",
										["unitId"] = 71,
										["skill"] = "Average",
										["y"] = -20000,
										["x"] = 30000,
										["name"] = "DictKey_UnitName_8",
										["heading"] = 1.5,
										["playerCanDrive"] = false,
									}, -- end of [1]
								}, -- end of ["units"]
								["y"] = -20000,
								["x"] = 30000,
								["name"] = "DictKey_GroupName_7",
								["start_time"] = 0,
							}, -- end of [1]
						}, -- end of ["group"]
					}, -- end of ["vehicle"]
					["ship"] = 
					{
						["group"] = 
						{
							[1] = 
							{
								["visible"] = false,
								["tasks"] = {},
								["uncontrollable"] = false,
								["route"] = 
								{
									["points"] = 
									{
										[1] = 
										{
											["alt"] = 0,
											["type"] = "Turning Point",
											["ETA"] = 0,
											["alt_type"] = "BARO",
											["formation_template"] = "",
											["y"] = -120012,
											["x"] = -60040,
											["ETA_locked"] = true,
											["speed"] = 5,
											["action"] = "Turning Point",
											["task"] = 
											{
												["id"] = "ComboTask",
												["params"] = 
												{
													["tasks"] = {},
												}, -- end of ["params"]
											}, -- end of ["task"]
											["speed_locked"] = true,
										}, -- end of [1]
										[2] = 
										{
											["alt"] = 0,
											["type"] = "Turning Point",
											["ETA"] = 4000,
											["alt_type"] = "BARO",
											["formation_template"] = "",
											["y"] = -120012,
											["x"] = -40040,
											["ETA_locked"] = false,
											["speed"] = 5,
											["action"] = "Turning Point",
											["task"] = 
											{
												["id"] = "ComboTask",
												["params"] = 
												{
													["tasks"] = {},
												}, -- end of ["params"]
											}, -- end of ["task"]
											["speed_locked"] = true,
										}, -- end of [2]
									}, -- end of ["points"]
								}, -- end of ["route"]
								["groupId"] = 10,
								["hidden"] = false,
								["units"] = 
								{
									[1] = 
									{
										["type"] = "Stennis",
										["unitId"] = 101,
										["skill"] = "High",
										["y"] = -120012,
										["x"] = -60040,
										["name"] = "Carrier-1",
										["heading"] = 0,
										["modulation"] = 0,
										["frequency"] = 127500000,
									}, -- end of [1]
								}, -- end of ["units"]
								["y"] = -120012,
								["x"] = -60040,
								["name"] = "Carrier",
								["start_time"] = 0,
							}, -- end of [1]
						}, -- end of ["group"]
					}, -- end of ["ship"]
					["static"] = 
					{
						["group"] = 
						{
							[1] = 
							{
								["heading"] = 0,
								["route"] = 
								{
									["points"] = 
									{
										[1] = 
										{
											["alt"] = 0,
											["type"] = "",
											["name"] = "",
											["y"] = -120000,
											["speed"] = 0,
											["x"] = -60000,
											["formation_template"] = "",
											["action"] = "",
											["linkUnit"] = 101,
										}, -- end of [1]
									}, -- end of ["points"]
								}, -- end of ["route"]
								["groupId"] = 9,
								["units"] = 
								{
									[1] = 
									{
										["category"] = "ADEquipment",
										["shape_name"] = "as32-31a",
										["type"] = "AS32-31A",
										["unitId"] = 91,
										["rate"] = 100,
										["y"] = -120000,
										["x"] = -60000,
										["name"] = "Deck truck",
										["heading"] = 0,
										["offsets"] = 
										{
											["y"] = 12.5,
											["angle"] = 0,
											["x"] = -40,
										}, -- end of ["offsets"]
									}, -- end of [1]
								}, -- end of ["units"]
								["y"] = -120000,
								["x"] = -60000,
								["name"] = "Deck truck",
								["dead"] = false,
								["linkOffset"] = true,
							}, -- end of [1]
						}, -- end of ["group"]
					}, -- end of ["static"]
				}, -- end of [1]
			}, -- end of ["country"]
		}, -- end of ["blue"]
		["red"] = 
		{
			["bullseye"] = 
			{
				["y"] = 52000,
				["x"] = -178000,
			}, -- end of ["bullseye"]
			["nav_points"] = {},
			["name"] = "red",
			["country"] = 
			{
				[1] = 
				{
					["id"] = 68,
					["name"] = "USSR",
					["vehicle"] = 
					{
						["group"] = 
						{
							[1] = 
							{
								["visible"] = false,
								["tasks"] = {},
								["uncontrollable"] = false,
								["task"] = "Ground Nothing",
								["taskSelected"] = true,
								["route"] = 
								{
									["spans"] = 
									{
										[1] = 
										{
											[1] = 
											{
												["y"] = 50000,
												["x"] = -10000,
											}, -- end of [1]
											[2] = 
											{
												["y"] = 56000,
												["x"] = -10000,
											}, -- end of [2]
										}, -- end of [1]
										[2] = 
										{
											[1] = 
											{
												["y"] = 56000,
												["x"] = -10000,
											}, -- end of [1]
											[2] = 
											{
												["y"] = 60000,
												["x"] = -10000,
											}, -- end of [2]
										}, -- end of [2]
										[3] = 
										{
											[1] = 
											{
												["y"] = 60000,
												["x"] = -10000,
											}, -- end of [1]
											[2] = 
											{
												["y"] = 60000,
												["x"] = -10000,
											}, -- end of [2]
										}, -- end of [3]
									}, -- end of ["spans"]
									["points"] = 
									{
										[1] = 
										{
											["alt"] = 0,
											["type"] = "Turning Point",
											["ETA"] = 0,
											["alt_type"] = "BARO",
											["formation_template"] = "",
											["y"] = 50000,
											["x"] = -10000,
											["ETA_locked"] = true,
											["speed"] = 0,
											["action"] = "On Road",
											["task"] = 
											{
												["id"] = "ComboTask",
												["params"] = 
												{
													["tasks"] = 
													{
														[1] = 
														{
															["number"] = 1,
															["auto"] = false,
															["enabled"] = true,
															["id"] = "WrappedAction",
															["params"] = 
															{
																["action"] = 
																{
																	["id"] = "Option",
																	["params"] = 
																	{
																		["name"] = 0,
																		["value"] = 2,
																	}, -- end of ["params"]
																}, -- end of ["action"]
															}, -- end of ["params"]
														}, -- end of [1]
														[2] = 
														{
															["number"] = 2,
															["auto"] = false,
															["enabled"] = true,
															["id"] = "WrappedAction",
															["params"] = 
															{
																["action"] = 
																{
																	["id"] = "Option",
																	["params"] = 
																	{
																		["name"] = 8,
																		["value"] = 1.2e+02,
																	}, -- end of ["params"]
																}, -- end of ["action"]
															}, -- end of ["params"]
														}, -- end of [2]
													}, -- end of ["tasks"]
												}, -- end of ["params"]
											}, -- end of ["task"]
											["speed_locked"] = true,
										}, -- end of [1]
										[2] = 
										{
											["alt"] = 0,
											["type"] = "Turning Point",
											["ETA"] = 540.00000000001,
											["alt_type"] = "BARO",
											["formation_template"] = "",
											["y"] = 56000,
											["x"] = -10000,
											["ETA_locked"] = false,
											["speed"] = 11.111111111111,
											["action"] = "On Road",
											["task"] = 
											{
												["id"] = "ComboTask",
												["params"] = 
												{
													["tasks"] = {},
												}, -- end of ["params"]
											}, -- end of ["task"]
											["speed_locked"] = true,
											["name"] = "DictKey_WptName_9",
										}, -- end of [2]
										[3] = 
										{
											["alt"] = 0,
											["type"] = "Turning Point",
											["ETA"] = 900.00000000002,
											["alt_type"] = "BARO",
											["formation_template"] = "",
											["y"] = 60000,
											["x"] = -10000,
											["ETA_locked"] = false,
											["speed"] = 11.111111111111,
											["action"] = "Off Road",
											["task"] = 
											{
												["id"] = "ComboTask",
												["params"] = 
												{
													["tasks"] = {},
												}, -- end of ["params"]
											}, -- end of ["task"]
											["speed_locked"] = true,
										}, -- end of [3]
									}, -- end of ["points"]
								}, -- end of ["route"]
								["groupId"] = 3,
								["hidden"] = false,
								["units"] = 
								{
									[1] = 
									{
										["coldAtStart"] = false,
										["type"] = "BRDM-2",
										["unitId"] = 31,
										["skill"] = "Average",
										["y"] = 50000,
										["x"] = -10000,
										["name"] = "Convoy-1",
										["heading"] = 1.5707963267948966,
										["playerCanDrive"] = false,
									}, -- end of [1]
									[2] = 
									{
										["coldAtStart"] = false,
										["type"] = "Ural-375",
										["unitId"] = 32,
										["skill"] = "Average",
										["y"] = 49970,
										["x"] = -10000,
										["name"] = "Convoy-2",
										["heading"] = 1.5707963267948966,
										["playerCanDrive"] = false,
									}, -- end of [2]
									[3] = 
									{
										["coldAtStart"] = false,
										["type"] = "Ural-375",
										["unitId"] = 33,
										["skill"] = "Average",
										["y"] = 49940,
										["x"] = -10000,
										["name"] = "Convoy-3",
										["heading"] = 1.5707963267948966,
										["playerCanDrive"] = false,
									}, -- end of [3]
								}, -- end of ["units"]
								["y"] = 50000,
								["x"] = -10000,
								["name"] = "Convoy",
								["start_time"] = 0,
							}, -- end of [1]
							[2] = 
							{
								["visible"] = false,
								["tasks"] = {},
								["uncontrollable"] = false,
								["task"] = "Ground Nothing",
								["taskSelected"] = true,
								["route"] = 
								{
									["spans"] = {},
									["points"] = 
									{
										[1] = 
										{
											["alt"] = 0,
											["type"] = "Turning Point",
											["ETA"] = 0,
											["alt_type"] = "BARO",
											["formation_template"] = "",
											["y"] = 60000,
											["x"] = -20000,
											["ETA_locked"] = true,
											["speed"] = 0,
											["action"] = "Off Road",
											["task"] = 
											{
												["id"] = "ComboTask",
												["params"] = 
												{
													["tasks"] = 
													{
														[1] = 
														{
															["number"] = 1,
															["auto"] = false,
															["enabled"] = true,
															["id"] = "WrappedAction",
															["params"] = 
															{
																["action"] = 
																{
																	["id"] = "Option",
																	["params"] = 
																	{
																		["name"] = 9,
																		["value"] = 2,
																	}, -- end of ["params"]
																}, -- end of ["action"]
															}, -- end of ["params"]
														}, -- end of [1]
													}, -- end of ["tasks"]
												}, -- end of ["params"]
											}, -- end of ["task"]
											["speed_locked"] = true,
										}, -- end of [1]
									}, -- end of ["points"]
								}, -- end of ["route"]
								["groupId"] = 4,
								["hidden"] = false,
								["units"] = 
								{
									[1] = 
									{
										["coldAtStart"] = false,
										["type"] = "Osa 9A33 ln",
										["unitId"] = 41,
										["skill"] = "Average",
										["y"] = 60000,
										["x"] = -20000,
										["name"] = "Target-1",
										["heading"] = 1.0041036076335e-07,
										["playerCanDrive"] = false,
									}, -- end of [1]
									[2] = 
									{
										["coldAtStart"] = false,
										["type"] = "Ural-375",
										["unitId"] = 42,
										["skill"] = "Average",
										["y"] = 60020,
										["x"] = -20030,
										["name"] = "Target-2",
										["heading"] = 3.1,
										["playerCanDrive"] = false,
									}, -- end of [2]
								}, -- end of ["units"]
								["y"] = 60000,
								["x"] = -20000,
								["name"] = "Target",
								["start_time"] = 0,
							}, -- end of [2]
							[3] = 
							{
								["visible"] = false,
								["tasks"] = {},
								["uncontrollable"] = false,
								["task"] = "Ground Nothing",
								["taskSelected"] = true,
								["route"] = 
								{
									["spans"] = {},
									["points"] = 
									{
										[1] = 
										{
											["alt"] = 0,
											["type"] = "Turning Point",
											["ETA"] = 0,
											["alt_type"] = "BARO",
											["formation_template"] = "",
											["y"] = 64000,
											["x"] = -22000,
											["ETA_locked"] = true,
											["speed"] = 0,
											["action"] = "Vee",
											["task"] = 
											{
												["id"] = "ComboTask",
												["params"] = 
												{
													["tasks"] = {},
												}, -- end of ["params"]
											}, -- end of ["task"]
											["speed_locked"] = true,
										}, -- end of [1]
									}, -- end of ["points"]
								}, -- end of ["route"]
								["groupId"] = 5,
								["hidden"] = false,
								["units"] = 
								{
									[1] = 
									{
										["coldAtStart"] = false,
										["type"] = "T-55",
										["unitId"] = 51,
										["skill"] = "Average",
										["y"] = 64000,
										["x"] = -22000,
										["name"] = "Reserve-1",
										["heading"] = 0,
										["playerCanDrive"] = false,
									}, -- end of [1]
								}, -- end of ["units"]
								["y"] = 64000,
								["x"] = -22000,
								["name"] = "Reserve",
								["start_time"] = 0,
								["lateActivation"] = true,
							}, -- end of [3]
						}, -- end of ["group"]
					}, -- end of ["vehicle"]
					["static"] = 
					{
						["group"] = 
						{
							[1] = 
							{
								["heading"] = 0,
								["route"] = 
								{
									["points"] = 
									{
										[1] = 
										{
											["alt"] = 0,
											["type"] = "",
											["name"] = "",
											["y"] = 62000,
											["speed"] = 0,
											["x"] = -24000,
											["formation_template"] = "",
											["action"] = "",
										}, -- end of [1]
									}, -- end of ["points"]
								}, -- end of ["route"]
								["groupId"] = 6,
								["units"] = 
								{
									[1] = 
									{
										["category"] = "Warehouses",
										["shape_name"] = "SkladC",
										["type"] = ".Ammunition depot",
										["unitId"] = 61,
										["rate"] = 100,
										["y"] = 62000,
										["x"] = -24000,
										["name"] = "Depot",
										["heading"] = 0,
									}, -- end of [1]
								}, -- end of ["units"]
								["y"] = 62000,
								["x"] = -24000,
								["name"] = "Depot",
								["dead"] = false,
							}, -- end of [1]
							[2] = 
							{
								["heading"] = 0,
								["route"] = 
								{
									["points"] = 
									{
										[1] = 
										{
											["alt"] = 0,
											["type"] = "",
											["name"] = "",
											["y"] = -21000,
											["speed"] = 0,
											["x"] = 31000,
											["formation_template"] = "",
											["action"] = "",
										}, -- end of [1]
									}, -- end of ["points"]
								}, -- end of ["route"]
								["groupId"] = 8,
								["units"] = 
								{
									[1] = 
									{
										["category"] = "Heliports",
										["shape_name"] = "invisiblefarp",
										["type"] = "Invisible FARP",
										["unitId"] = 81,
										["rate"] = 100,
										["y"] = -21000,
										["x"] = 31000,
										["name"] = "Pad",
										["heading"] = 0,
										["heliport_callsign_id"] = 1,
										["heliport_modulation"] = 0,
										["heliport_frequency"] = "127.5",
									}, -- end of [1]
								}, -- end of ["units"]
								["y"] = -21000,
								["x"] = 31000,
								["name"] = "Pad",
								["dead"] = false,
							}, -- end of [2]
						}, -- end of ["group"]
					}, -- end of ["static"]
					["helicopter"] = 
					{
						["group"] = 
						{
							[1] = 
							{
								["modulation"] = 0,
								["tasks"] = {},
								["radioSet"] = false,
								["task"] = "Transport",
								["uncontrolled"] = false,
								["route"] = 
								{
									["points"] = 
									{
										[1] = 
										{
											["alt"] = 0,
											["type"] = "TakeOffParking",
											["ETA"] = 0,
											["alt_type"] = "BARO",
											["formation_template"] = "",
											["y"] = -21000,
											["x"] = 31000,
											["ETA_locked"] = true,
											["speed"] = 0,
											["action"] = "From Parking Area",
											["task"] = 
											{
												["id"] = "ComboTask",
												["params"] = 
												{
													["tasks"] = {},
												}, -- end of ["params"]
											}, -- end of ["task"]
											["speed_locked"] = true,
											["helipadId"] = 81,
											["linkUnit"] = 81,
										}, -- end of [1]
									}, -- end of ["points"]
								}, -- end of ["route"]
								["groupId"] = 14,
								["hidden"] = false,
								["units"] = 
								{
									[1] = 
									{
										["alt"] = 0,
										["alt_type"] = "BARO",
										["livery_id"] = "default",
										["skill"] = "Client",
										["speed"] = 0,
										["type"] = "Mi-8MT",
										["unitId"] = 141,
										["psi"] = 0,
										["onboard_num"] = "141",
										["x"] = 31000,
										["name"] = "Hip-1",
										["payload"] = 
										{
											["pylons"] = 
											{
												[1] = 
												{
													["CLSID"] = "{AIM-9M}",
												}, -- end of [1]
											}, -- end of ["pylons"]
											["fuel"] = 3249,
											["flare"] = 60,
											["ammo_type"] = 1,
											["chaff"] = 60,
											["gun"] = 100,
										}, -- end of ["payload"]
										["y"] = -21000,
										["heading"] = 0,
										["callsign"] = 101,
										["parking"] = "1",
										["parking_id"] = "1",
									}, -- end of [1]
								}, -- end of ["units"]
								["y"] = -21000,
								["x"] = 31000,
								["name"] = "Hip",
								["communication"] = true,
								["start_time"] = 0,
								["frequency"] = 251,
								["dynSpawnTemplate"] = true,
							}, -- end of [1]
						}, -- end of ["group"]
					}, -- end of ["helicopter"]
				}, -- end of [1]
			}, -- end of ["country"]
		}, -- end of ["red"]
	}, -- end of ["coalition"]
	["sortie"] = "DictKey_sortie_5",
	["version"] = 23,
	["trigrules"] = 
	{
		[1] = 
		{
			["rules"] = 
			{
				[1] = 
				{
					["coalitionlist"] = "red",
					["unitType"] = "ALL",
					["group"] = 4,
					["zone"] = "",
					["predicate"] = "c_group_dead",
				}, -- end of [1]
				[2] = 
				{
					["predicate"] = "c_unit_dead",
					["unit"] = 42,
					["zone"] = "",
				}, -- end of [2]
			}, -- end of ["rules"]
			["comment"] = "Reserve comes",
			["eventlist"] = "",
			["actions"] = 
			{
				[1] = 
				{
					["predicate"] = "a_activate_group",
					["group"] = 5,
					["zone"] = "",
					["start_delay"] = 0,
				}, -- end of [1]
			}, -- end of ["actions"]
			["predicate"] = "triggerOnce",
		}, -- end of [1]
		[2] = 
		{
			["rules"] = 
			{
				[1] = 
				{
					["predicate"] = "c_part_of_coalition_in_zone",
					["zone"] = 1,
					["group"] = 3,
				}, -- end of [1]
			}, -- end of ["rules"]
			["comment"] = "Into the zone",
			["eventlist"] = "",
			["actions"] = 
			{
				[1] = 
				{
					["predicate"] = "a_do_script",
					["text"] = "Group.getByName('Convoy')",
				}, -- end of [1]
			}, -- end of ["actions"]
			["predicate"] = "triggerOnce",
		}, -- end of [2]
	}, -- end of ["trigrules"]
	["currentKey"] = 1500,
	["failures"] = {},
	["forcedOptions"] = {},
	["start_time"] = 28800,
} -- end of mission
