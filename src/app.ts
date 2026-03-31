import { chromium, Browser, Page } from "playwright"
import path, { join, dirname } from "path"
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "fs"
import { getProjectCacheDirectory } from "./helpers/utils"
interface ImageGenerationOptions {
	content: string
	model_name?: string
	ratio?: string
	resolution?: string
}

const home = "https://jimeng.jianying.com/ai-tool/home"
const generate = "https://jimeng.jianying.com/ai-tool/generate?type=image&workspace=0"
const cookiesPath = join(getProjectCacheDirectory(), "cookies.json")
const viewport = { width: 1920 * 0.8, height: 1080 * 0.8 }
const downloadsPath = join(getProjectCacheDirectory(), "downloads")

class JimengImageGenerator {
	public browser: Browser | null = null
	public page: Page | null = null
	public _isLogin: boolean | null = null
	public generating: boolean = false
	public generateId: string | null = null
	public imageCount: number | null = null
	public pollingInterval: NodeJS.Timeout | undefined = undefined
	public headless: boolean | null = null
	public commonConfig: {
		default_model_index: number
		model_list: {
			model_name: string
			model_tip: string
			model_req_key: string
			resolution_map: string[]
		}[]
	} = { default_model_index: 0, model_list: [] }
	public loginCallback: ((isLogin: boolean) => void) | null = null
	public async checkLogin(): Promise<boolean> {
		return new Promise(async (resolve) => {
			if (this._isLogin === null) {
				this.loginCallback = (isLogin) => resolve(isLogin === true)
				try {
					await this.page?.reload()
				} catch (error) {}
			} else {
				resolve(this._isLogin === true)
			}
		})
	}
	public async loadCookies(): Promise<void> {
		if (existsSync(cookiesPath) && this.page) {
			console.log("loadCookies", cookiesPath)
			await this.page.context().addCookies(JSON.parse(readFileSync(cookiesPath, "utf-8")))
		}
	}

	public async saveCookies(): Promise<void> {
		if (this.page) {
			writeFileSync(cookiesPath, JSON.stringify(await this.page.context().cookies(), null, 2))
		}
	}

	public async launchBrowser(headless: boolean): Promise<void> {
		await this.browser?.close()
		this.browser = await chromium.launch({ headless })
		this.page = await this.browser.newPage()
		await this.page.setViewportSize(viewport)
	}

	async initialize({ headless = false }: { headless: boolean }): Promise<void> {
		console.log(`Launching browser (headless: ${headless})...`)
		if (this.headless === null) {
			this.headless = headless // save user's headless setting
		}
		await this.launchBrowser(headless)
		console.log("goto", home)
		await this.loadCookies()

		try {
			await this.page!.goto(home)
		} catch (error) {
			console.log(error)
		}

		this.page!.on("load", async () => {
			const _url = this.page!.url()
			console.log(`\n[INFO] Page loaded/refreshed: ${_url}\n`)
		})
		let isJumpout = false
		this.page!.on("response", async (response) => {
			const _url = decodeURIComponent(response.url())
			// if (/passport\/account\/info\/v2/.test(_url)) {
			// 	return
			// }
			if (/get_enable_list|get_user_local_item_list/.test(_url)) {
				// console.log(`response: ${_url}`)
				try {
					const text = await response.text()
					const json = JSON.parse(text)
					this._isLogin = json.errmsg === "success"
					if (this.loginCallback) {
						this.loginCallback(this._isLogin)
						this.loginCallback = null
					}
					if (this._isLogin) {
						console.log("✅ login check: success")
						this.saveCookies()
						if (headless !== this.headless) {
							isJumpout = true
							this.initialize({ headless: this.headless === true ? true : false })
						}
					} else {
						console.warn(`❌ login check: ${json.errmsg}`)
						if (headless && !isJumpout) {
							isJumpout = true
							this.initialize({ headless: false })
						}
					}
				} catch (error) {
					console.log(error)
				}
			}
			if (/aigc_draft\/generate/.test(_url)) {
				try {
					const text = await response.text()
					const json = JSON.parse(text)
					this.generateId = json.data.aigc_data.submit_id
					console.log(`task submitted, generateId: ${this.generateId}`)
				} catch (error) {
					console.log(error)
				}
				return
			}
			if (/get_history_by_ids/.test(_url)) {
				try {
					const text = await response.text()
					const json = JSON.parse(text)
					if (!json.data[this.generateId!] || !this.generateId) {
						return
					}
					console.log(`progress: ${json.data[this.generateId].finished_image_count} / ${json.data[this.generateId].total_image_count}`)
					this.imageCount = json.data[this.generateId].total_image_count
				} catch (error) {
					console.log(`Error parsing request payload: ${error}`)
				}
			}
			if (/get_common_config/.test(_url)) {
				try {
					const text = await response.text()
					const json = JSON.parse(text)
					this.commonConfig = {
						default_model_index: json.data.default_model_index !== undefined ? json.data.default_model_index : json.data.default_model_idx,
						model_list: json.data.model_list.map((item: any) => ({
							model_name: item.model_name,
							model_tip: item.model_tip,
							model_req_key: item.model_req_key,
							resolution_map: Object.keys(item.resolution_map || {}),
						})),
					}
				} catch (error) {
					console.log(`Error parsing request payload: ${error}`)
				}
			}
		})
		this.page!.on("request", async (request) => {
			// get_common_config
		})
	}
	getCommonConfig(): Promise<typeof this.commonConfig> {
		return new Promise((resolve) => {
			resolve(this.commonConfig)
		})
	}
	async generateImage(options: ImageGenerationOptions): Promise<string[] | string> {
		if (!this.page) throw new Error("Page not initialized. Call initialize() first.")

		await this.page.goto(generate)
		await this.page.waitForLoadState("networkidle")

		const allDialogs = await this.page.getByRole("dialog").all()
		console.log(`Found ${allDialogs.length} dialogs`)
		for (const dialog of allDialogs) {
			await dialog.locator('div[class^="close-icon-wrapper"]').click()
		}

		const { content, model_name, ratio, resolution } = options
		const textboxes = await this.page.getByRole("textbox").all()

		// Find the textbox with contenteditable="true"
		let editableTextbox = null
		for (const textbox of textboxes) {
			const isContentEditable = await textbox.getAttribute("contenteditable")
			if (isContentEditable === "true") {
				editableTextbox = textbox
				break
			}
		}
		if (!editableTextbox) {
			editableTextbox = await this.page.locator('textarea[class*="prompt-textarea"]').first()
		}
		if (!editableTextbox) {
			throw new Error("Could not find textbox with contenteditable='true', textarea[class*='prompt-textarea']")
		}
		const toolbar = await this.page.locator('div[class*="toolbar-settings-"]')
		if (model_name) {
			const default_model = this.commonConfig.model_list[this.commonConfig.default_model_index]
			await toolbar.getByText(default_model.model_name).hover()
			console.log("step 1: model hover")
			await toolbar.getByText(default_model.model_name).click()
			console.log("step 2: model click")
			const model_popup = await this.page.locator('div[class*="lv-select-popup-"]')
			await model_popup.getByText(model_name).click()
			console.log("step 3: model set")
		}
		if (ratio || resolution) {
			await toolbar.getByText("智能比例").hover()
			console.log("step 1: ratio hover")
			await toolbar.getByText("智能比例").click()
			console.log("step 2: ratio select")
			const ratio_popup = await this.page.locator('div[class*="lv-popover-content"]')

			if (ratio) {
				console.log(`ratio value: ${ratio}`)
				await ratio_popup.getByText(ratio).click()
				console.log("ratio set")
			}
			if (resolution) {
				console.log(`resolution value: ${resolution}`)
				await ratio_popup.getByText(resolution).click()
				console.log("resolution set")
			}
		}

		console.log(`content: ${content.substring(0, 50)}...`)
		await editableTextbox.click()
		console.log(`step 1: textbox click`)
		await this.page.keyboard.type(content)
		console.log(`step 2: type content`)
		await this.page.keyboard.press("Enter")
		console.log(`step 3: submit`)
		this.generating = true
		this.imageCount = null
		this.generateId = null
		const result = await this.polling(downloadsPath)
		console.log(`result: ${result}`)
		if (typeof result === "string") {
			return result
		}
		return result
	}
	polling(_downloadsPath: string): Promise<string[] | string> {
		return new Promise<string[] | string>(async (resolve) => {
			clearTimeout(this.pollingInterval)
			const date = new Date().toLocaleString("zh").replace(/\/|:| /g, "")
			const finalPath: string[] = []
			let generateIdCheck = 0
			let retryDownload = 0,
				maxRetryDownload = 5
			const interval = () => {
				this.pollingInterval = setTimeout(async () => {
					generateIdCheck++
					if (generateIdCheck === 3 && !this.generateId) {
						resolve("no generate id, generate failed, please try again")
						return
					}
					if (!this.page) {
						return
					}
					let container
					try {
						container = await this.page.locator(`div[data-id="${this.generateId}"]`).first()
					} catch (error) {
						resolve("container by generate id not found, generate failed, please try again")
						return
					}
					if (!container) {
						console.log("container not found")
						interval()
						return
					}
					if (this.imageCount === null) {
						// console.log("waiting ...")
						interval()
						return
					}
					const count = await container.locator('div[class*="image-record-item"]').count()
					if (count !== this.imageCount) {
						// console.log(`${count} / ${this.imageCount} images generated, waiting ...`)
						interval()
						return
					}
					console.log(`${count} images generated`)
					try {
						for (let i = finalPath.length; i < count; i++) {
							console.log(`downloading image, ${i + 1} / ${count}`)
							const imageRecordItem = await container.locator('div[class*="image-record-item"]').nth(i)
							await imageRecordItem.hover()
							console.log("step 1: imageRecordItem hover")
							const options = await imageRecordItem.locator('div[class*="button-group-top-"]').first() // choice top operations
							console.log("step 2: options find")
							const download = await options.locator('span[class*="action-button"]') // download button is the first button in the top options
							console.log("step 3: download find")
							const downloadEventPromise = this.page.waitForEvent("download", { timeout: 60000 })
							await download.nth(0).click({ force: true, trial: false })
							console.log("step 4: download click")
							const downloadEvent = await downloadEventPromise
							const imagePath = path.join(_downloadsPath, `${date}-${i}.png`)
							await downloadEvent.saveAs(imagePath)
							finalPath.push(imagePath)
							console.log(`step 5: download saved, index: ${i}, path: ${imagePath}`)
						}
						if (finalPath.length === count) {
							resolve(finalPath)
							return
						}
						if (retryDownload > maxRetryDownload) {
							resolve("download failed, please try again")
							return
						}
						console.log(`${finalPath.length} / ${count} images downloaded, try again`, "times:", retryDownload)
						retryDownload++
						interval()
					} catch (error) {
						console.log(error)
						if (finalPath.length > 0) {
							if (retryDownload > maxRetryDownload) {
								resolve("download failed, please try again")
								return
							}
							retryDownload++
							console.log(`${finalPath.length} / ${count} images downloaded, try again`, "times:", retryDownload)
						}
						interval()
					}
				}, 5000)
			}
			interval()
		})
	}
	async close(): Promise<void> {
		await this.saveCookies()
		await this.browser?.close()
		this.browser = null
		this.page = null
	}
}

export { JimengImageGenerator, ImageGenerationOptions }
