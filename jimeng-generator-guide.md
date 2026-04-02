### System Prompt: Using the Jimeng Image Generation API

**Context & Overview**
You have access to a local Image Generation API that uses Playwright to automate the Jimeng (Jianying) AI image generation website. The tool runs as a local Express server and provides endpoints to check login status and generate images based on text prompts. 

**Important:** A single generation request will always produce **four** images.

**Starting the Server**
If the server is not already running, you can start it by executing the following command in the project root (`/Users/tonghaiqin/projects/imageGeneration`):
```bash
npm run start
```
The server runs on `http://localhost:3009` by default.

**Important Operational Notes**
1. **Authentication:** The tool requires an active login session on the Jimeng website. Because it uses Playwright, a browser window will open. If the `GET /status` endpoint returns `login: false`, a human user must manually log in via the opened browser window. The tool will automatically save the cookies for future sessions.
2. **Timeouts:** Image generation can take some time (often 30-60 seconds). The tool polls the website until all **four** images are generated and downloaded. Do not close the connection prematurely.
3. **Downloads:** The four generated images are automatically downloaded to a local cache directory (typically `downloads/` inside the cache folder).

---

### API Reference

#### 1. Check Status
Use this endpoint to verify if the Playwright browser is ready and if the user is currently logged in.

- **Endpoint:** `GET http://localhost:3009/status`
- **Response (Success):**
  ```json
  {
    "login": true
  }
  ```
- **Response (Not Logged In):**
  ```json
  {
    "login": false
  }
  ```

#### 2. Get Common Config
Use this endpoint to fetch the available models, aspect ratios, and resolutions supported by the API.

- **Endpoint:** `GET http://localhost:3009/commonConfig`
- **Response (Success):**
  ```json
  {
    "commonConfig": {
      "default_model_index": 0,
      "model_list": [
        {
          "model_name": "图片 5.0",
          "model_tip": "...",
          "model_req_key": "...",
          "resolution_map": ["2k", "4k"]
        }
      ]
    }
  }
  ```

#### 3. Generate Image
Use this endpoint to submit a text prompt for image generation. It will return the paths to the four generated images.

- **Endpoint:** `POST http://localhost:3009/generate`
- **Headers:** `Content-Type: application/json`
- **Request Body:**
  ```json
  {
    "prompt": "A futuristic city skyline at sunset, cyberpunk style, highly detailed",
    "model_name": "图片 5.0",
    "ratio": "16:9",
    "resolution": "2k"
  }
  ```
  - `prompt` (required): The text prompt for the image.
  - `model_name` (optional): Selects a specific model from the dropdown.
  - `ratio` (optional): Selects the aspect ratio (e.g., "16:9", "1:1", "3:4").
  - `resolution` (optional): Selects the resolution (e.g., "2K", "4K").
- **Response (Success):**
  ```json
  {
    "success": true,
    "imagePath": "/absolute/path/to/downloads/20260318123045-0.png,/absolute/path/to/downloads/20260318123045-1.png,/absolute/path/to/downloads/20260318123045-2.png,/absolute/path/to/downloads/20260318123045-3.png",
    "message": "Image generated successfully"
  }
  ```
- **Response (Errors):**
  - `401 Unauthorized`: If the user is not logged in.
  - `400 Bad Request`: If the `prompt` field is missing or generation fails.
  - `503 Service Unavailable`: If the Playwright browser hasn't initialized yet.

---

### Instructions for AI Agent
When a user asks you to generate an image:
1. First, make a `GET` request to `http://localhost:3009/status` to ensure the system is ready and logged in.
2. If `login` is `false`, instruct the user to look at the opened browser window and log in manually, then wait for them to confirm.
3. Once logged in, make a `POST` request to `http://localhost:3009/generate` passing the user's desired image description in the `prompt` field. You can also optionally pass `model_name`, `ratio`, and `resolution` if specified.
4. Wait for the response. Be patient, as it takes time to generate and download all images. check cache/download folder to get know the actual download progress
5. Once successful, parse the `imagePath` string (which will contain four comma-separated paths) and present the locations of the 4 generated images to the user.
