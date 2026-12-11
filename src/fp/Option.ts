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

export abstract class Option<T> {
	declare static Some: typeof Some;
	declare static None: typeof None;
	declare static empty: Option<never>;

	abstract get isEmpty(): boolean;
	abstract get isDefined(): boolean;
	abstract getOrElse<U>(value: U): T | U;
	abstract flatMap<U>(k: (x: T) => Option<U>): Option<U>;
	abstract map<U>(f: (x: T) => U): Option<U>;
	abstract foreach(f: (x: T) => void): void;

	/** Whether there is a value (then its type is Some, which has the value as get). */
	isSome(): this is Some<T> {
		return this.isDefined;
	}
}

class Some<T> extends Option<T> {
	get: T;

	constructor(value: T) {
		super();
		this.get = value;
	}

	get isEmpty(): boolean {
		return false;
	}

	get isDefined(): boolean {
		return true;
	}

	getOrElse<U>(ignore: U): T | U {
		return this.get;
	}

	flatMap<U>(k: (x: T) => Option<U>): Option<U> {
		return k(this.get);
	}

	map<U>(f: (x: T) => U): Option<U> {
		return new Some(f(this.get));
	}

	foreach(f: (x: T) => void): void {
		f(this.get);
	}

	override toString(): string {
		return "Some(" + this.get + ")";
	}

	static unapply<T>(x: Some<T>): Option<T> {
		return new Some(x.get);
	}
}

class None extends Option<never> {
	constructor() {
		super();
	}

	get isEmpty(): boolean {
		return true;
	}

	get isDefined(): boolean {
		return false;
	}

	getOrElse<U>(value: U): U {
		return value;
	}

	flatMap<U>(k: (x: never) => Option<U>): Option<U> {
		return this;
	}

	foreach(f: (x: never) => void): void {}

	map<U>(k: (x: never) => U): Option<U> {
		return this;
	}

	override toString(): string {
		return "None";
	}

	static unapply(x: None): Option<None> {
		return new Some(x);
	}
}

Option.Some = Some;
Option.None = None;
Option.empty = new None();

export type {Some, None};
