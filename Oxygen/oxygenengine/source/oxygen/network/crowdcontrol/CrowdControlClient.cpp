/*
*	Part of the Oxygen Engine / Sonic 3 A.I.R. software distribution.
*	Copyright (C) 2017-2026 by Eukaryot
*
*	Published under the GNU GPLv3 open source software license, see license.txt
*	or https://www.gnu.org/licenses/gpl-3.0.en.html
*/

#include "oxygen/pch.h"
#include "oxygen/network/crowdcontrol/CrowdControlClient.h"
#include "oxygen/application/Application.h"
#include "oxygen/helper/JsonHelper.h"
#include "oxygen/simulation/CodeExec.h"
#include "oxygen/simulation/LogDisplay.h"
#include "oxygen/simulation/Simulation.h"

#include <lemon/program/ModuleBindingsBuilder.h>
#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#include "oxygen/simulation/EmulatorInterface.h"
#endif

// Functionality kindly provided by CodenameGamma, thanks!
class ProfanityChecker
{
public:
	static std::string sanitizeViewerName(const std::string& input)
	{
		std::string result;
		size_t reserveLen = input.length() < MaxViewerNameLength ? input.length() : MaxViewerNameLength;
		result.reserve(reserveLen);

		const unsigned char* str = reinterpret_cast<const unsigned char*>(input.c_str());
		while (*str && result.length() < MaxViewerNameLength)
		{
			char32_t ch = 0;
			if ((*str & 0x80) == 0x00)
			{
				ch = *str++;
			}
			else if ((*str & 0xe0) == 0xc0)
			{
				ch = ((*str & 0x1f) << 6) | (str[1] & 0x3f);
				str += 2;
			}
			else if ((*str & 0xf0) == 0xe0)
			{
				ch = ((*str & 0x0f) << 12) | ((str[1] & 0x3f) << 6) | (str[2] & 0x3f);
				str += 3;
			}
			else if ((*str & 0xf8) == 0xf0)
			{
				ch = ((*str & 0x07) << 18) | ((str[1] & 0x3f) << 12) | ((str[2] & 0x3f) << 6) | (str[3] & 0x3f);
				str += 4;
			}
			else
			{
				++str;
				continue;
			}

			if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') ||
				(ch >= '0' && ch <= '9') || ch == '.' || ch == '!' || ch == '_')
			{
				result += static_cast<char>(ch);
			}
			else
			{
				char replacement = replaceDiacriticChar(ch);
				if (replacement != 0)
					result += replacement;
			}
		}

		// If result is empty or profane, fallback to "Viewer"
		if (result.empty() || containsLightProfanity(result))
		{
			return "Viewer";
		}
		return result;
	}

private:
	static constexpr size_t MaxViewerNameLength = 20;

	static bool containsLightProfanity(const std::string& name)
	{
		static const std::string badWords[] =  // The Fact these have to exist in my code at all makes me sad AF
		{
			// Mild to strong profanity
			"ass", "arse", "asshole", "bastard", "bitch", "bloody", "bollock", "bullshit",
			"crap", "cuck", "cunt", "damn", "dick", "dildo", "dyke", "fuck", "fucker", "fucking",
			"fuk", "goddamn", "hell", "jackass", "jerkoff", "motherfucker", "nigga", "nigger",
			"penis", "piss", "prick", "pussy", "retard", "shit", "shitty", "slut", "tard",
			"twat", "vagina", "wank", "whore",

			// Homophobic/transphobic/racist slurs
			"tranny", "fag", "faggot", "kike", "chink", "gook", "spic", "beaner", "wetback",
			"coon", "porchmonkey", "gypsy", "jigaboo", "raghead", "shemale", "nazi", "heilhitler"
		};
		std::string lowerName = name;
		std::transform(lowerName.begin(), lowerName.end(), lowerName.begin(), ::tolower);

		for (const auto& word : badWords)
		{
			if (lowerName.find(word) != std::string::npos)
				return true;
		}
		return false;
	}

	static char replaceDiacriticChar(char32_t ch)
	{
		static const std::unordered_map<char32_t, char> replacements =
		{
			// Lowercase
			{ U'á', 'a' }, { U'à', 'a' }, { U'ä', 'a' }, { U'â', 'a' }, { U'ã', 'a' }, { U'å', 'a' },
			{ U'é', 'e' }, { U'è', 'e' }, { U'ë', 'e' }, { U'ê', 'e' },
			{ U'í', 'i' }, { U'ì', 'i' }, { U'ï', 'i' }, { U'î', 'i' },
			{ U'ó', 'o' }, { U'ò', 'o' }, { U'ö', 'o' }, { U'ô', 'o' }, { U'õ', 'o' },
			{ U'ú', 'u' }, { U'ù', 'u' }, { U'ü', 'u' }, { U'û', 'u' },
			{ U'ñ', 'n' },
			// Uppercase
			{ U'Á', 'A' }, { U'À', 'A' }, { U'Ä', 'A' }, { U'Â', 'A' }, { U'Ã', 'A' }, { U'Å', 'A' },
			{ U'É', 'E' }, { U'È', 'E' }, { U'Ë', 'E' }, { U'Ê', 'E' },
			{ U'Í', 'I' }, { U'Ì', 'I' }, { U'Ï', 'I' }, { U'Î', 'I' },
			{ U'Ó', 'O' }, { U'Ò', 'O' }, { U'Ö', 'O' }, { U'Ô', 'O' }, { U'Õ', 'O' },
			{ U'Ú', 'U' }, { U'Ù', 'U' }, { U'Ü', 'U' }, { U'Û', 'U' },
			{ U'Ñ', 'N' }
		};

		auto it = replacements.find(ch);
		return it != replacements.end() ? it->second : 0;
	}
};



#ifdef __EMSCRIPTEN__
// TikTok gift effects, applied directly to RAM (addresses and values taken from the lemon scripts)
namespace tiktokgifts
{
	constexpr uint32 PLAYER = 0xffffb000;
	constexpr int TIMED_FRAMES = 30 * 60;		// 30 seconds of game frames
	int sInvincibleFrames = 0;
	int sSpeedFrames = 0;
	int sChaseFrames = 0;			// "Heart Me" danger mode: trap boxes keep dropping for 30 seconds
	int sNextTrapIn = 0;
	uint16 sLastFrameCounter = 0;

	bool isInLevel(EmulatorInterface& emu)
	{
		return (emu.readMemory8(0xfffff600) & 0x7f) == 0x0c;
	}

	// The game decrements these countdowns once every 8 frames
	uint8 countdownFor(int frames)
	{
		return (frames > 0) ? (uint8)((frames + 7) / 8 + 1) : 1;		// 1 lets the game remove the effect itself
	}

	void keepInvincibility(EmulatorInterface& emu)
	{
		if (emu.readMemory8(0xfffffe19) != 0 || emu.readMemory8(0xfffff667) != 0)	// Leave Super forms alone
			return;

		emu.writeMemory8(PLAYER + 0x2b, emu.readMemory8(PLAYER + 0x2b) | 0x02);
		emu.writeMemory8(PLAYER + 0x35, countdownFor(sInvincibleFrames));
		if (emu.readMemory32(0xffffcd7c) == 0)
		{
			emu.writeMemory32(0xffffcd7c, 0x0187f0);		// Invincibility.Init (stars)
			emu.writeMemory16(0xffffcd7c + 0x42, (uint16)PLAYER);
		}
	}

	void raise(EmulatorInterface& emu, uint32 address, uint16 value)
	{
		if (emu.readMemory16(address) < value)
			emu.writeMemory16(address, value);
	}

	void keepSpeedShoes(EmulatorInterface& emu)
	{
		emu.writeMemory8(PLAYER + 0x2b, emu.readMemory8(PLAYER + 0x2b) | 0x04);
		emu.writeMemory8(PLAYER + 0x36, countdownFor(sSpeedFrames));

		const bool underwater = (emu.readMemory8(PLAYER + 0x2a) & 0x40) != 0;
		const uint32 caps = (emu.readMemory8(PLAYER + 0x38) == 1) ? 0xfffffec0 : 0xfffff760;	// Tails has his own
		raise(emu, caps,     underwater ? 0x600 : 0xc00);
		raise(emu, caps + 2, underwater ? 0x0c  : 0x18);
		raise(emu, caps + 4, underwater ? 0x40  : 0x80);
	}

	// Monitor boxes are spawned by the script (tiktok_live_effects.lemon), which knows the object slots.
	// type = monitor type: 1 life, 2 Robotnik trap, 3 rings, 4 speed shoes, 5 fire, 6 lightning, 7 bubble, 8 invincibility
	void spawnBox(int type, const char* viewer)
	{
		if (CrowdControlClient::hasInstance())
			CrowdControlClient::instance().enqueueExternalEffect(0, "spawn_box", type, 0, viewer);
	}

	int randomBoxType(EmulatorInterface& emu)
	{
		static uint32 state = 0x2545f491u;
		state ^= (uint32)emu.readMemory16(0xfffffe04) * 2654435761u + 0x9e3779b9u;
		state ^= state << 13;  state ^= state >> 17;  state ^= state << 5;
		static const int types[] = { 3, 3, 4, 5, 6, 7, 8, 1, 2 };		// rings (x2), speed, 3 shields, invincibility, life, Eggman trap
		return types[state % (sizeof(types) / sizeof(types[0]))];
	}

	void update()
	{
		if ((sInvincibleFrames <= 0 && sSpeedFrames <= 0 && sChaseFrames <= 0) || !EmulatorInterface::hasInstance())
			return;

		EmulatorInterface& emu = EmulatorInterface::instance();
		const uint8 mode = emu.readMemory8(0xfffff600) & 0x7f;
		if (mode == 0x00 || mode == 0x04)		// Back at startup or title screen: drop running effects
		{
			sInvincibleFrames = 0;
			sSpeedFrames = 0;
			sChaseFrames = 0;
			return;
		}
		if (mode != 0x0c)
			return;

		// Count game frames, so that pausing the game also pauses the 30 seconds
		const uint16 frameCounter = emu.readMemory16(0xfffffe04);
		int elapsed = (uint16)(frameCounter - sLastFrameCounter);
		sLastFrameCounter = frameCounter;
		if (elapsed == 0)
			return;
		if (elapsed > 10)		// Counter was reset by a level (re)start
			elapsed = 1;

		if (sInvincibleFrames > 0)
		{
			sInvincibleFrames -= elapsed;
			keepInvincibility(emu);
		}
		if (sSpeedFrames > 0)
		{
			sSpeedFrames -= elapsed;
			keepSpeedShoes(emu);
		}
		if (sChaseFrames > 0)
		{
			sChaseFrames -= elapsed;
			sNextTrapIn -= elapsed;
			if (sChaseFrames > 0 && sNextTrapIn <= 0)
			{
				sNextTrapIn = 5 * 60;		// A Robotnik trap box every 5 seconds
				spawnBox(0x02, "Chase");
			}
		}
	}

	void addRings(EmulatorInterface& emu, int amount)
	{
		const int next = std::min<int>(emu.readMemory16(0xfffffe20) + amount, 999);
		emu.writeMemory16(0xfffffe20, (uint16)next);
		emu.writeMemory8(0xfffffe1d, emu.readMemory8(0xfffffe1d) | 0x81);	// Redraw all digits
	}

	void addLives(EmulatorInterface& emu, int amount)
	{
		emu.writeMemory8(0xfffffe12, (uint8)std::min<int>(emu.readMemory8(0xfffffe12) + amount, 99));
		emu.writeMemory8(0xfffffe1c, emu.readMemory8(0xfffffe1c) + 1);
	}

	// type: 0 = classic, 0x10 = fire, 0x20 = lightning, 0x40 = bubble
	void giveShield(EmulatorInterface& emu, uint8 type, uint32 initAddress)
	{
		emu.writeMemory8(PLAYER + 0x2b, (uint8)((emu.readMemory8(PLAYER + 0x2b) & ~0x71) | 0x01 | type));
		emu.writeMemory32(0xffffcce8, initAddress);
		emu.writeMemory16(0xffffcce8 + 0x42, (uint16)PLAYER);
	}

	void startInvincibility(EmulatorInterface& emu)
	{
		sInvincibleFrames = TIMED_FRAMES;
		sLastFrameCounter = emu.readMemory16(0xfffffe04);
		keepInvincibility(emu);
	}

	void startSpeedShoes(EmulatorInterface& emu)
	{
		sSpeedFrames = TIMED_FRAMES;
		sLastFrameCounter = emu.readMemory16(0xfffffe04);
		keepSpeedShoes(emu);
	}

	// Returns false for unknown codes
	bool apply(EmulatorInterface& emu, const std::string& code, int count)
	{
		if (code == "rose")				{ addRings(emu, 10 * count); }
		else if (code == "gg")			{ addRings(emu, 5 * count); }
		else if (code == "ice_cream")	{ startSpeedShoes(emu); }
		else if (code == "finger_heart"){ giveShield(emu, 0x00, 0x0194ce); }
		else if (code == "panda")		{ addLives(emu, count); }
		else if (code == "gamepad")		{ giveShield(emu, 0x20, 0x0196c2); }
		else if (code == "doughnut")	{ addRings(emu, 50 * count); }
		else if (code == "hat")			{ startInvincibility(emu); startSpeedShoes(emu); }
		else if (code == "confetti")	{ addRings(emu, 100 * count); giveShield(emu, 0x10, 0x0195a6); }
		else if (code == "sunglasses")	{ giveShield(emu, 0x40, 0x0198be); startInvincibility(emu); startSpeedShoes(emu); }
		// Super transformation needs more than RAM flags, so rocket uses the invincibility fallback
		else if (code == "rocket")		{ addRings(emu, 50 * count); startInvincibility(emu); }
		else if (code == "galaxy")		{ addRings(emu, 999); addLives(emu, 5 * count); giveShield(emu, 0x20, 0x0196c2); startInvincibility(emu); startSpeedShoes(emu); }
		// Building blocks for effects bound to gifts from the web page (gift -> effect mapping)
		else if (code == "rings_100")		{ addRings(emu, 100 * count); }
		else if (code == "rings_999")		{ addRings(emu, 999); }
		else if (code == "invincibility")	{ startInvincibility(emu); }
		else if (code == "shield_fire")		{ giveShield(emu, 0x10, 0x0195a6); }
		else if (code == "shield_bubble")	{ giveShield(emu, 0x40, 0x0198be); }
		// Interactive live events (not gifts)
		else if (code == "spawn_ring_box")		{ spawnBox(0x03, "Likes"); }
		else if (code == "spawn_random_box")	{ spawnBox(randomBoxType(emu), "Shares"); }
		else if (code == "exe_chase")			{ sChaseFrames = TIMED_FRAMES; sNextTrapIn = 0; sLastFrameCounter = emu.readMemory16(0xfffffe04); }
		else								{ return false; }
		return true;
	}
}
#endif



bool CrowdControlClient::startConnection()
{
	if (mSetupDone)
	{
		// Already connected?
		if (mSocket.isValid())
			return true;
		mSetupDone = false;
	}

	Sockets::startupSockets();

	// Assume a locally running instance of the Crowd Control app
	if (!mSocket.connectTo("127.0.0.1", 58430))
		return false;

	LogDisplay::instance().setLogDisplay("Now connected to Crowd Control!", 10.0f);

	// Done
	mSetupDone = true;
	return true;
}

void CrowdControlClient::stopConnection()
{
	mSocket.close();
	mSetupDone = false;
}

void CrowdControlClient::updateConnection(float timeElapsed)
{
#ifdef __EMSCRIPTEN__
	tiktokgifts::update();
#endif
#if 0
	// Test for script function call if not connected to CC
	{
		static float timeout = 3.0f;
		timeout -= std::min(timeElapsed, 0.05f);
		if (timeout < 0.0f)
		{
			triggerEffect("AddRing");
			timeout = 5.0f;
		}
	}
#endif
{
	std::deque<Request> pending;
{
	std::lock_guard<std::mutex> lock(mExternalQueueMutex);
	pending.swap(mExternalQueue);
}
	for (const Request& req : pending)
		{
			triggerEffect(req);
		}
}
	
	if (!mSetupDone)
		return;

	TCPSocket::ReceiveResult result;
	if (mSocket.receiveNonBlocking(result) && !result.mBuffer.empty())
	{
		std::string errors;
		Json::Value jsonRoot = rmx::JsonHelper::loadFromMemory(result.mBuffer, &errors);
		if (jsonRoot.isObject())
		{
			evaluateRequestJson(jsonRoot);
		}
	}
}

void CrowdControlClient::sendResponse(uint32 id, uint8 status, lemon::StringRef message)
{
	// Send back a response JSON to Crowd Control
	std::string response = "{";
	response += "\"id\":" + std::to_string(id);
	response += ",\"status\":" + std::to_string(status);
	if (!message.isEmpty())
		response += ",\"message\":\"" + std::string(message.getString()) + "\"";
	response += "}";

	mSocket.sendData((const uint8*)response.c_str(), response.length() + 1);
}

void CrowdControlClient::registerScriptBindings(lemon::ModuleBindingsBuilder& builder)
{
	const BitFlagSet<lemon::Function::Flag> defaultFlags(lemon::Function::Flag::ALLOW_INLINE_EXECUTION);

	builder.addNativeFunction("CrowdControl.sendResponse", lemon::wrap(CrowdControlClient::instance(), &CrowdControlClient::sendResponse), defaultFlags)
		.setParameters("id", "status", "message");
}

void CrowdControlClient::evaluateRequestJson(const Json::Value& requestJson)
{
	// Read request properties from the JSON
	Request request;
	request.mViewer = "Viewer";		// Fallback viewer name

	JsonHelper jsonHelper(requestJson);
	if (!jsonHelper.tryReadInt("id", request.mId))
		return;
	if (!jsonHelper.tryReadAsInt("type", request.mType))
		return;

	const bool hasCode     = jsonHelper.tryReadString("code", request.mCode);
	const bool hasMessage  = jsonHelper.tryReadString("message", request.mMessage);
	const bool hasCost     = jsonHelper.tryReadInt("cost", request.mCost);
	const bool hasDuration = jsonHelper.tryReadInt("duration", request.mDuration);
	const bool hasQuantity = jsonHelper.tryReadInt("quantity", request.mQuantity);
	const bool hasViewer   = jsonHelper.tryReadString("viewer", request.mViewer);

	if (hasViewer)
	{
		ProfanityChecker::sanitizeViewerName(request.mViewer);
	}

	switch (request.mType)
	{
		case RequestType::START:
		{
			// Trigger the effect
			triggerEffect(request);

			// Note that we're not sending a response right away, but scripts will have to handle that by calling "CrowdControl.sendResponse"
			break;
		}

		default:
			break;
	}
}

void CrowdControlClient::triggerEffect(const Request& request)
{
	// Prepare and execute script call
	CodeExec& codeExec = Application::instance().getSimulation().getCodeExec();
	LemonScriptRuntime& runtime = codeExec.getLemonScriptRuntime();

	// Call signature: "void CrowdControl.triggerEffect(u32 id, string code, s32 quantity, s32 duration, string viewer)"
	CodeExec::FunctionExecData execData;
	execData.mParams.mReturnType = &lemon::PredefinedDataTypes::VOID;
	execData.mParams.mParams.emplace_back(lemon::PredefinedDataTypes::UINT_32, request.mId);
	execData.mParams.mParams.emplace_back(lemon::PredefinedDataTypes::STRING, runtime.getInternalLemonRuntime().addString(request.mCode));
	execData.mParams.mParams.emplace_back(lemon::PredefinedDataTypes::INT_32, request.mQuantity);
	execData.mParams.mParams.emplace_back(lemon::PredefinedDataTypes::INT_32, request.mDuration);
	execData.mParams.mParams.emplace_back(lemon::PredefinedDataTypes::STRING, runtime.getInternalLemonRuntime().addString(request.mViewer));
	codeExec.executeScriptFunction("CrowdControl.triggerEffect", false, &execData);
}
void CrowdControlClient::enqueueExternalEffect(uint32 id, const std::string& code, int32 quantity, int32 duration, const std::string& viewer)
{
	Request req;
req.mId = (int)id;
req.mType = RequestType::START;
req.mCode = code;
req.mQuantity = quantity;
req.mDuration = duration;
req.mViewer = viewer;
    std::lock_guard<std::mutex> lock(mExternalQueueMutex);
mExternalQueue.push_back(std::move(req));
}
#ifdef __EMSCRIPTEN__
extern "C" {
// Return value: >= 0 ring count after the effect, -1 no emulator, -2 unknown code (queued for scripts), <= -100 not in a level (-(mode + 100))
EMSCRIPTEN_KEEPALIVE
int32_t s3air_trigger_gift_effect(uint32_t id, const char* code, int32_t quantity, int32_t duration, const char* viewer)
{
    const std::string effectCode = code ? code : "";
    if (!EmulatorInterface::hasInstance())
        return -1;

    EmulatorInterface& emu = EmulatorInterface::instance();
    if (!tiktokgifts::isInLevel(emu))
        return -(int32_t)(emu.readMemory8(0xfffff600) + 100);

    const int count = std::max(1, std::min<int>(quantity, 999));
    if (!tiktokgifts::apply(emu, effectCode, count))
    {
        if (CrowdControlClient::hasInstance())
            CrowdControlClient::instance().enqueueExternalEffect(id, effectCode, quantity, duration, viewer ? viewer : "Viewer");
        return -2;
    }
    return (int32_t)emu.readMemory16(0xfffffe20);
}
}
#endif
