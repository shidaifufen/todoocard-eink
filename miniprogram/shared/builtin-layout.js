// Weather boards from layouts/default.json.
export const builtinWeather = {
  "weather": {
    "name": "天气看板",
    "sources": [
      "weather"
    ],
    "nodes": [
      {
        "type": "rect",
        "x": 32,
        "y": 37,
        "width": 13,
        "height": 13,
        "fill": "red"
      },
      {
        "type": "text",
        "x": 55,
        "y": 27,
        "width": 275,
        "height": 44,
        "text": "天气看板",
        "textSize": 30,
        "color": "black",
        "bold": true,
        "wrap": false
      },
      {
        "type": "text",
        "x": 335,
        "y": 31,
        "width": 161,
        "height": 28,
        "text": "{{weatherCity}}",
        "textSize": 16,
        "color": "black",
        "align": "right",
        "wrap": false
      },
      {
        "type": "rect",
        "x": 32,
        "y": 88,
        "width": 464,
        "height": 3,
        "fill": "black"
      },
      {
        "type": "rect",
        "x": 32,
        "y": 88,
        "width": 93,
        "height": 4,
        "fill": "red"
      },
      {
        "type": "text",
        "x": 32,
        "y": 131,
        "width": 310,
        "height": 138,
        "text": "{{weatherTemp}}°",
        "textSize": 116,
        "color": "red",
        "bold": true,
        "wrap": false
      },
      {
        "type": "text",
        "x": 32,
        "y": 272,
        "width": 330,
        "height": 44,
        "text": "{{weatherText}}",
        "textSize": 30,
        "color": "black",
        "bold": true,
        "wrap": false
      },
      {
        "type": "weatherIcon",
        "x": 371,
        "y": 165,
        "width": 116,
        "height": 116
      },
      {
        "type": "rect",
        "x": 32,
        "y": 335,
        "width": 464,
        "height": 8,
        "fill": "yellow"
      },
      {
        "type": "text",
        "x": 32,
        "y": 374,
        "width": 145,
        "height": 29,
        "text": "最高",
        "textSize": 20,
        "color": "black"
      },
      {
        "type": "text",
        "x": 32,
        "y": 405,
        "width": 145,
        "height": 49,
        "text": "{{weatherHigh}}°",
        "textSize": 37,
        "color": "black",
        "bold": true,
        "wrap": false
      },
      {
        "type": "rect",
        "x": 32,
        "y": 465,
        "width": 32,
        "height": 7,
        "fill": "red"
      },
      {
        "type": "text",
        "x": 186.66666666666666,
        "y": 374,
        "width": 145,
        "height": 29,
        "text": "最低",
        "textSize": 20,
        "color": "black"
      },
      {
        "type": "text",
        "x": 186.66666666666666,
        "y": 405,
        "width": 145,
        "height": 49,
        "text": "{{weatherLow}}°",
        "textSize": 37,
        "color": "black",
        "bold": true,
        "wrap": false
      },
      {
        "type": "rect",
        "x": 186.66666666666666,
        "y": 465,
        "width": 32,
        "height": 7,
        "fill": "blue"
      },
      {
        "type": "text",
        "x": 341.3333333333333,
        "y": 374,
        "width": 145,
        "height": 29,
        "text": "AQI·美标",
        "textSize": 20,
        "color": "black"
      },
      {
        "type": "text",
        "x": 341.3333333333333,
        "y": 405,
        "width": 145,
        "height": 49,
        "text": "{{weatherAqi}}",
        "textSize": 37,
        "color": "green",
        "bold": true,
        "wrap": false
      },
      {
        "type": "rect",
        "x": 341.3333333333333,
        "y": 465,
        "width": 32,
        "height": 7,
        "fill": "green"
      },
      {
        "type": "rect",
        "x": 32,
        "y": 495,
        "width": 464,
        "height": 2,
        "fill": "black"
      },
      {
        "type": "weatherHours",
        "x": 32,
        "y": 505,
        "width": 464,
        "height": 122
      },
      {
        "type": "text",
        "x": 32,
        "y": 631,
        "width": 464,
        "height": 31,
        "text": "未来三天 · 气温范围",
        "textSize": 21,
        "color": "black",
        "bold": true
      },
      {
        "type": "forecastBars",
        "x": 32,
        "y": 661,
        "width": 464,
        "height": 79
      },
      {
        "type": "text",
        "x": 32,
        "y": 744,
        "width": 464,
        "height": 28,
        "text": "Open-Meteo · {{weatherUpdated}}",
        "textSize": 16,
        "color": "black"
      }
    ]
  },
  "weather2": {
    "name": "色块天气",
    "sources": [
      "weather"
    ],
    "nodes": [
      {
        "type": "rect",
        "x": 32,
        "y": 32,
        "width": 464,
        "height": 84,
        "fill": "white",
        "border": "black",
        "borderWidth": 2
      },
      {
        "type": "rect",
        "x": 310,
        "y": 32,
        "width": 186,
        "height": 84,
        "fill": "yellow",
        "border": "black",
        "borderWidth": 2
      },
      {
        "type": "text",
        "x": 46,
        "y": 42,
        "width": 248,
        "height": 40,
        "text": "{{weatherCity}}",
        "textSize": 29,
        "color": "black",
        "bold": true,
        "wrap": false
      },
      {
        "type": "text",
        "x": 46,
        "y": 81,
        "width": 248,
        "height": 25,
        "text": "色块天气",
        "textSize": 17,
        "color": "black"
      },
      {
        "type": "text",
        "x": 330,
        "y": 40,
        "width": 150,
        "height": 34,
        "text": "{{week}}",
        "textSize": 25,
        "color": "black",
        "bold": true
      },
      {
        "type": "text",
        "x": 330,
        "y": 73,
        "width": 150,
        "height": 34,
        "text": "{{time}}",
        "textSize": 26,
        "color": "black"
      },
      {
        "type": "rect",
        "x": 32,
        "y": 116,
        "width": 278,
        "height": 250,
        "fill": "white",
        "border": "black",
        "borderWidth": 2
      },
      {
        "type": "rect",
        "x": 310,
        "y": 116,
        "width": 186,
        "height": 132,
        "fill": "aqiColor",
        "border": "black",
        "borderWidth": 2
      },
      {
        "type": "rect",
        "x": 310,
        "y": 248,
        "width": 186,
        "height": 118,
        "fill": "white",
        "border": "black",
        "borderWidth": 2
      },
      {
        "type": "text",
        "x": 48,
        "y": 145,
        "width": 246,
        "height": 107,
        "text": "{{weatherTemp}}°",
        "textSize": 88,
        "color": "black",
        "bold": true,
        "wrap": false
      },
      {
        "type": "text",
        "x": 48,
        "y": 258,
        "width": 245,
        "height": 43,
        "text": "{{weatherText}}",
        "textSize": 30,
        "color": "black",
        "bold": true,
        "wrap": false
      },
      {
        "type": "text",
        "x": 48,
        "y": 313,
        "width": 245,
        "height": 34,
        "text": "今日 {{weatherLow}}～{{weatherHigh}}°",
        "textSize": 21,
        "color": "black"
      },
      {
        "type": "weatherIcon",
        "x": 242,
        "y": 124,
        "width": 54,
        "height": 54
      },
      {
        "type": "text",
        "x": 322,
        "y": 126,
        "width": 162,
        "height": 28,
        "text": "空气 AQI·美标",
        "textSize": 17,
        "color": "aqiInk",
        "bold": true
      },
      {
        "type": "text",
        "x": 322,
        "y": 161,
        "width": 162,
        "height": 60,
        "text": "{{weatherAqi}}",
        "textSize": 48,
        "color": "aqiInk"
      },
      {
        "type": "text",
        "x": 322,
        "y": 269,
        "width": 162,
        "height": 33,
        "text": "湿度 {{weatherHumidity}}%",
        "textSize": 20,
        "color": "black"
      },
      {
        "type": "text",
        "x": 322,
        "y": 312,
        "width": 162,
        "height": 33,
        "text": "体感 {{weatherFeels}}°",
        "textSize": 20,
        "color": "black"
      },
      {
        "type": "rect",
        "x": 32,
        "y": 366,
        "width": 464,
        "height": 167,
        "fill": "white",
        "border": "black",
        "borderWidth": 2
      },
      {
        "type": "text",
        "x": 46,
        "y": 372,
        "width": 435,
        "height": 36,
        "text": "未来三天",
        "textSize": 23,
        "color": "blue",
        "bold": true
      },
      {
        "type": "forecastBars",
        "x": 46,
        "y": 416,
        "width": 436,
        "height": 101
      },
      {
        "type": "rect",
        "x": 32,
        "y": 533,
        "width": 232,
        "height": 187,
        "fill": "blue",
        "border": "black",
        "borderWidth": 2
      },
      {
        "type": "rect",
        "x": 264,
        "y": 533,
        "width": 232,
        "height": 187,
        "fill": "white",
        "border": "black",
        "borderWidth": 2
      },
      {
        "type": "text",
        "x": 46,
        "y": 541,
        "width": 200,
        "height": 34,
        "text": "日出 / 日落",
        "textSize": 22,
        "color": "white",
        "bold": true
      },
      {
        "type": "text",
        "x": 46,
        "y": 587,
        "width": 50,
        "height": 27,
        "text": "日出",
        "textSize": 17,
        "color": "white"
      },
      {
        "type": "text",
        "x": 100,
        "y": 577,
        "width": 145,
        "height": 40,
        "text": "{{weatherSunrise}}",
        "textSize": 27,
        "color": "white"
      },
      {
        "type": "text",
        "x": 46,
        "y": 652,
        "width": 50,
        "height": 27,
        "text": "日落",
        "textSize": 17,
        "color": "white"
      },
      {
        "type": "text",
        "x": 100,
        "y": 642,
        "width": 145,
        "height": 40,
        "text": "{{weatherSunset}}",
        "textSize": 27,
        "color": "white"
      },
      {
        "type": "text",
        "x": 278,
        "y": 541,
        "width": 200,
        "height": 34,
        "text": "穿衣参考",
        "textSize": 22,
        "color": "black",
        "bold": true
      },
      {
        "type": "text",
        "x": 278,
        "y": 584,
        "width": 200,
        "height": 70,
        "text": "{{wearAdvice}}",
        "textSize": 20,
        "color": "black"
      },
      {
        "type": "text",
        "x": 278,
        "y": 672,
        "width": 200,
        "height": 26,
        "text": "更新 {{weatherUpdated}}",
        "textSize": 14,
        "color": "black"
      },
      {
        "type": "rect",
        "x": 32,
        "y": 720,
        "width": 464,
        "height": 40,
        "fill": "white",
        "border": "black",
        "borderWidth": 2
      },
      {
        "type": "text",
        "x": 46,
        "y": 727,
        "width": 436,
        "height": 27,
        "text": "Open-Meteo · 城市天气与空气质量",
        "textSize": 16,
        "color": "black"
      }
    ]
  }
};
