/*************************************************************
 *
 *  Copyright (c) 2011-2021 Isao Sonobe <sonoisa@gmail.com>
 *
 *  Licensed under the Apache License, Version 2.0 (the "License");
 *  you may not use this file except in compliance with the License.
 *  You may obtain a copy of the License at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 *  Unless required by applicable law or agreed to in writing, software
 *  distributed under the License is distributed on an "AS IS" BASIS,
 *  WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 *  See the License for the specific language governing permissions and
 *  limitations under the License.
 */

import {Option} from "./Option.js";

/**
 * A class that can be matched by Matcher: instanceof selects it, and its
 * static unapply extracts the value passed to the case function.
 */
export interface Extractor<X, V> {
	new (...args: never[]): X;
	unapply(x: X): Option<V>;
}

export class Matcher<R> {
	// each case gives the result of its function if it matches the value
	cases: ((x: unknown) => Option<R>)[];

	constructor() {
		this.cases = [];
	}

	Case<X, V>(klass: Extractor<X, V>, f: (v: V) => R): this {
		this.cases.push(function (x) {
			return x instanceof klass ? klass.unapply(x).map(f) : Option.empty;
		});
		return this;
	}

	match(x: unknown): R {
		for (var i = 0; i < this.cases.length; i++) {
			var result = this.cases[i](x);
			if (result.isSome()) {
				return result.get;
			}
		}
		throw new MatchError(x);
	}
}

export class MatchError {
	obj: unknown;

	constructor(obj: unknown) {
		this.obj = obj;
	}

	//	getMessage() {
	//		if (this.obj === null) {
	//			return "null"
	//		} else {
	//			return obj.toString() + " (of class " + obj. + ")"
	//		}
	//	}

	toString(): string {
		return "MatchError(" + this.obj + ")";
	}
}
