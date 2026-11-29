package com.shidaifufen.todocard

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.concurrent.ConcurrentHashMap

/** China Weather resolves the locality. Tencent provides observations and forecasts. */
internal object DomesticWeather {
    private data class City(val province: String, val name: String)
    private val cities = ConcurrentHashMap<String, City>()
    private val china = ZoneId.of("Asia/Shanghai")
    private val observationTime = DateTimeFormatter.ofPattern("yyyyMMddHHmm")

    private fun encode(value: String) = URLEncoder.encode(value, "UTF-8")

    suspend fun load(place: WeatherData.Place, card: Render.Card): Render.Card {
        check(place.latitude in 18.0..54.0 && place.longitude in 73.0..135.0) { "国内天气未覆盖此地点" }
        val name = place.label.substringBefore(" · ").trim()
        val city = cities[name] ?: resolve(name).also { cities[name] = it }
        val url = "https://wis.qq.com/weather/common?source=xw&weather_type=observe%7Cforecast_1h%7Cforecast_24h%7Cair%7Crise" +
            "&province=${encode(city.province)}&city=${encode(city.name)}"
        return parse(JSONObject(WeatherData.request(url, referer = "https://tianqi.qq.com/")),
            city.name, place, card, LocalDateTime.now(china))
    }

    private suspend fun resolve(name: String): City {
        val query = weatherCityQueries[name.removeSuffix("市")] ?: name
        val address = "https://toy1.weather.com.cn/search?cityname=${encode(query)}"
        val reply = WeatherData.request(address, referer = "https://www.weather.com.cn/")
        val matches = JSONArray(reply.trim().removePrefix("(").removeSuffix(")"))
        val candidate = (0 until matches.length()).map {
            matches.getJSONObject(it).getString("ref").split('~')
        }.firstOrNull { fields ->
            fields.size >= 10 && fields[0].matches(Regex("101\\d{6}")) &&
                (fields[2].equals(name, true) || fields[3].equals(name, true) ||
                    fields[2].removeSuffix("市") == name.removeSuffix("市"))
        } ?: error("未找到国内天气城市 $name")
        return City(candidate[9], candidate[2])
    }

    private fun rows(value: JSONObject?): List<JSONObject> = value?.keys()?.asSequence()
        ?.mapNotNull { value.optJSONObject(it) }?.toList().orEmpty()

    internal fun parse(reply: JSONObject, name: String, place: WeatherData.Place, card: Render.Card,
                       now: LocalDateTime): Render.Card {
        val data = reply.getJSONObject("data")
        val current = data.getJSONObject("observe")
        val time = LocalDateTime.parse(current.getString("update_time"), observationTime)
        WeatherData.requireFresh(time, now)
        val day = now.toLocalDate().toString()
        val forecast = rows(data.optJSONObject("forecast_24h"))
            .filter { it.optString("time") >= day }.sortedBy { it.getString("time") }
        val today = forecast.firstOrNull { it.optString("time") == day } ?: error("国内天气缺少今日预报")
        val hours = rows(data.optJSONObject("forecast_1h"))
            .filter { it.optString("update_time") >= now.withMinute(0).format(observationTime) + "00" }
            .sortedBy { it.getString("update_time") }.take(6).mapNotNull {
                val rawTime = it.optString("update_time")
                val degree = it.optString("degree").toFloatOrNull()
                if (rawTime.length < 12 || degree == null) null else Render.WeatherHour(
                    rawTime.substring(8, 10) + ":" + rawTime.substring(10, 12), degree,
                    wmoCode(it.optString("weather_code")))
            }
        val sun = rows(data.optJSONObject("rise")).firstOrNull { it.optString("time") == day.replace("-", "") }
        return card.copy(
            weatherCity = name,
            weatherAuto = false,
            weatherText = current.getString("weather"),
            weatherCode = wmoCode(current.optString("weather_code")),
            weatherTemp = current.getString("degree").toInt().toString(),
            weatherHigh = today.getString("max_degree").toInt().toString(),
            weatherLow = today.getString("min_degree").toInt().toString(),
            weatherAqi = data.optJSONObject("air")?.optString("aqi")?.takeIf { it.toIntOrNull() != null }.orEmpty(),
            weatherHumidity = current.optString("humidity").takeIf { it.toIntOrNull() != null }.orEmpty(),
            weatherFeels = "",
            weatherSunrise = sun?.optString("sunrise").orEmpty(),
            weatherSunset = sun?.optString("sunset").orEmpty(),
            weatherLatitude = place.latitude.toString(),
            weatherLongitude = place.longitude.toString(),
            weatherUpdated = time.format(WeatherData.displayTime),
            weatherSource = "腾讯天气",
            weatherHours = hours,
            weatherForecast = forecast.drop(1).take(3).map {
                "${it.getString("time").takeLast(5)} ${it.getString("day_weather")} " +
                    "${it.getString("min_degree")}~${it.getString("max_degree")}°"
            },
        )
    }

    private fun wmoCode(code: String) = when (code) {
        "00" -> 0
        "01" -> 2
        "02" -> 3
        "03" -> 80
        "04", "05" -> 95
        "06", "13", "14", "15", "16", "17" -> 73
        "07", "08", "09", "10", "11", "12", "19" -> 63
        "18", "20", "29", "30", "31", "53" -> 45
        else -> -1
    }
}
